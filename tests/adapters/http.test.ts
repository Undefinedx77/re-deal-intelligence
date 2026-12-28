import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createIntakeServer } from '../../src/adapters/http/server.js';
import { sendSignedDeal, SendError } from '../../src/adapters/http/client.js';
import { silentLogger } from '../../src/adapters/log.js';
import type { Sink } from '../../src/adapters/sink/types.js';
import type { DealRow } from '../../src/core/pipeline.js';
import { signPayload } from '../../src/core/signing.js';
import { loadServerConfig } from '../../src/config/load.js';
import { buyers, deals, TEST_SECRET } from '../helpers.js';

const NOW_MS = 1_800_000_000_000;
let server: Server | undefined;
afterEach(async () => {
  await new Promise<void>((done) => (server ? server.close(() => done()) : done()));
  server = undefined;
});

async function start(over: Record<string, string> = {}, extra: { sink?: Sink<DealRow>; now?: () => number } = {}): Promise<string> {
  const config = loadServerConfig({ RDI_WEBHOOK_SECRET: TEST_SECRET, RDI_RATE_LIMIT_BURST: '50', RDI_MAX_BODY_BYTES: '4096', ...over });
  server = createIntakeServer({ config, buyers, log: silentLogger, now: extra.now ?? (() => NOW_MS), ...(extra.sink ? { sink: extra.sink } : {}) });
  await new Promise<void>((done) => server?.listen(0, '127.0.0.1', done));
  return `http://127.0.0.1:${(server?.address() as AddressInfo).port}`;
}

function signedInit(body: string, at = NOW_MS / 1000, secret = TEST_SECRET): RequestInit {
  return { method: 'POST', headers: { 'content-type': 'application/json', ...signPayload(secret, body, at) }, body };
}

const dealBody = JSON.stringify(deals[0]);

describe('intake server', () => {
  it('scores a signed deal and writes it to the sink', async () => {
    const written: DealRow[] = [];
    const base = await start({}, { sink: { id: 'mem', write: async (rows) => (written.push(...rows), { inserted: rows.length, updated: 0, total: written.length }) } });
    const res = await fetch(`${base}/deals`, signedInit(dealBody));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ score: 14, tier: 'PRIORITY', mao: 374_500, suggested_offer: 355_500, recommendation: 'NEGOTIATE', top_buyers: [{ buyer_id: 'buyer-001', fit_score: 99 }, { buyer_id: 'buyer-003', fit_score: 83 }] });
    expect(written).toHaveLength(1);
    expect(res.headers.get('cache-control')).toBe('no-store');
  });

  it('401 without a signature, with a wrong secret, or with a stale timestamp', async () => {
    const base = await start();
    const unsigned = await fetch(`${base}/deals`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: dealBody });
    expect(unsigned.status).toBe(401);
    expect(await unsigned.json()).toEqual({ error: 'unauthorized' });
    expect((await fetch(`${base}/deals`, signedInit(dealBody, NOW_MS / 1000, `${TEST_SECRET}-other`))).status).toBe(401);
    expect((await fetch(`${base}/deals`, signedInit(dealBody, NOW_MS / 1000 - 301))).status).toBe(401);
  });

  it('409 when the same signed request is replayed inside the window (F-05)', async () => {
    const base = await start();
    const init = signedInit(dealBody);
    expect((await fetch(`${base}/deals`, init)).status).toBe(200);
    const replay = await fetch(`${base}/deals`, init);
    expect(replay.status).toBe(409);
    expect(await replay.json()).toEqual({ error: 'replayed_request' });
  });

  it('400 for invalid JSON and invalid deals, without echoing payload values', async () => {
    const base = await start();
    expect((await fetch(`${base}/deals`, signedInit('{not json'))).status).toBe(400);
    const bad = await fetch(`${base}/deals`, signedInit(JSON.stringify({ address: '', zip_code: 'PRIVATE-ZIP', listed_price: 0 })));
    expect(bad.status).toBe(400);
    const text = await bad.text();
    expect(JSON.parse(text)).toEqual({ error: 'invalid_deal', details: ['address is required', 'zip_code must be 5 digits', 'listed_price must be a positive number'] });
    expect(text).not.toContain('PRIVATE-ZIP');
  });

  it('413 for an oversized body, by header and by stream', async () => {
    const base = await start();
    const big = JSON.stringify({ ...deals[0], listing_description: 'x'.repeat(5000) });
    expect((await fetch(`${base}/deals`, signedInit(big))).status).toBe(413);
    const chunked = new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode(big)); c.close(); } });
    const res = await fetch(`${base}/deals`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: chunked, duplex: 'half' } as RequestInit);
    expect(res.status).toBe(413);
  });

  it('415 for a non-JSON content type', async () => {
    const base = await start();
    expect((await fetch(`${base}/deals`, { method: 'POST', headers: { 'content-type': 'text/plain' }, body: dealBody })).status).toBe(415);
  });

  it('429 with Retry-After after a burst', async () => {
    const base = await start({ RDI_RATE_LIMIT_BURST: '2', RDI_RATE_LIMIT_PER_MINUTE: '6' });
    const statuses = [];
    for (let i = 0; i < 3; i += 1) statuses.push((await fetch(`${base}/deals`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).status);
    expect(statuses).toEqual([401, 401, 429]);
    const limited = await fetch(`${base}/deals`, { method: 'POST', body: '{}' });
    expect(limited.headers.get('retry-after')).toBe('10');
  });

  it('cuts off slow clients long before the Node default', async () => {
    await start();
    expect(server?.requestTimeout).toBe(15_000);
    expect(server?.headersTimeout).toBe(10_000);
  });

  it('health check, 404 and 405', async () => {
    const base = await start();
    expect(await (await fetch(`${base}/healthz`)).json()).toEqual({ ok: true });
    expect((await fetch(`${base}/nope`)).status).toBe(404);
    const wrong = await fetch(`${base}/deals`);
    expect([wrong.status, wrong.headers.get('allow')]).toEqual([405, 'POST']);
    expect((await fetch(`${base}/healthz`, { method: 'POST' })).status).toBe(405);
  });

  it('500 without details when the sink fails', async () => {
    const base = await start({}, { sink: { id: 'broken', write: async () => { throw new Error('disk full at /private/path'); } } });
    const res = await fetch(`${base}/deals`, signedInit(dealBody));
    expect(res.status).toBe(500);
    expect(await res.text()).toBe('{"error":"internal_error"}');
  });
});

describe('signed client', () => {
  it('delivers to the real server and is accepted', async () => {
    const base = await start();
    const result = await sendSignedDeal(deals[5], { url: `${base}/deals`, secret: TEST_SECRET, now: () => NOW_MS });
    expect(result).toMatchObject({ status: 200, attempts: 1, body: { score: 13, tier: 'PRIORITY' } });
  });

  it('re-signs each retry so the server does not see a replay', async () => {
    let clock = NOW_MS;
    const seen: string[] = [];
    const fetchMock = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      seen.push(String((init?.headers as Record<string, string>)['x-signature']));
      return seen.length < 3 ? new Response('busy', { status: 503 }) : new Response('{"ok":true}', { status: 200 });
    });
    const result = await sendSignedDeal({ a: 1 }, {
      url: 'http://127.0.0.1:1/deals', secret: TEST_SECRET, fetch: fetchMock as typeof fetch,
      now: () => (clock += 1000), retry: { sleep: async () => {}, random: () => 0 },
    });
    expect(result.attempts).toBe(3);
    expect(new Set(seen).size).toBe(3);
  });

  it('waits for Retry-After on 429, retries network errors, and stops on 4xx', async () => {
    const sleeps: number[] = [];
    const responses = [() => { throw new TypeError('fetch failed'); }, () => new Response('', { status: 429, headers: { 'retry-after': '2' } }), () => new Response('{"error":"unauthorized"}', { status: 401 })];
    const fetchMock = vi.fn(async () => (responses.shift() as () => Response)());
    const error = await sendSignedDeal({ a: 1 }, { url: 'http://x/deals', secret: TEST_SECRET, fetch: fetchMock as unknown as typeof fetch, now: () => NOW_MS, retry: { sleep: async (ms) => void sleeps.push(ms), random: () => 0 } }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(SendError);
    expect((error as SendError).status).toBe(401);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(sleeps).toEqual([0, 2000]);
  });
});
