// Optional intake server: POST /deals with an HMAC-signed JSON body, GET /healthz.
// Order of checks: route → rate limit → content type → body size → signature → replay → JSON → schema.
// Responses carry error codes, never payload values.

import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { ServerConfig } from '../../config/schema.js';
import { analyzeDeal, toDealRow, type DealRow } from '../../core/pipeline.js';
import { SIGNATURE_HEADER, TIMESTAMP_HEADER, verifySignature } from '../../core/signing.js';
import { signalCodes } from '../../core/scoring.js';
import type { MarketMedians } from '../../core/deal.js';
import type { Logger } from '../log.js';
import type { Sink } from '../sink/types.js';
import { RateLimiter } from './rate-limit.js';
import { ReplayCache } from './replay-cache.js';

export interface IntakeDeps {
  readonly config: ServerConfig;
  readonly buyers: readonly unknown[];
  readonly medians?: MarketMedians;
  readonly sink?: Sink<DealRow>;
  readonly log: Logger;
  /** Current time in ms (injected for tests). */
  readonly now?: () => number;
}

class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(code);
  }
}

function send(res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}): void {
  const text = JSON.stringify(body);
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...headers });
  res.end(text);
}

function readBody(req: IncomingMessage, limit: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const declared = Number(req.headers['content-length']);
    if (Number.isFinite(declared) && declared > limit) {
      reject(new HttpError(413, 'payload_too_large'));
      req.resume();
      return;
    }
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > limit) {
        reject(new HttpError(413, 'payload_too_large'));
        req.removeAllListeners('data');
        req.resume();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', () => reject(new HttpError(400, 'bad_request')));
  });
}

function header(req: IncomingMessage, name: string): string | undefined {
  const value = req.headers[name];
  return Array.isArray(value) ? value[0] : value;
}

// Slow clients are cut off well before Node's 5-minute default request timeout.
export const REQUEST_TIMEOUT_MS = 15_000;
export const HEADERS_TIMEOUT_MS = 10_000;

export function createIntakeServer(deps: IntakeDeps): Server {
  const now = deps.now ?? Date.now;
  const { config, log } = deps;
  const limiter = new RateLimiter({ perMinute: config.RDI_RATE_LIMIT_PER_MINUTE, burst: config.RDI_RATE_LIMIT_BURST, now });
  const replays = new ReplayCache(config.RDI_SIGNATURE_TOLERANCE_SECONDS);

  async function handleDeal(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const type = header(req, 'content-type') ?? '';
    if (!/^application\/json(\s*;|$)/i.test(type)) throw new HttpError(415, 'unsupported_media_type');
    const rawBody = await readBody(req, config.RDI_MAX_BODY_BYTES);

    const nowSeconds = Math.floor(now() / 1000);
    const signature = header(req, SIGNATURE_HEADER);
    const verdict = verifySignature({
      secret: config.RDI_WEBHOOK_SECRET,
      rawBody,
      timestamp: header(req, TIMESTAMP_HEADER),
      signature,
      now: nowSeconds,
      toleranceSeconds: config.RDI_SIGNATURE_TOLERANCE_SECONDS,
    });
    if (!verdict.ok) {
      log.warn('intake.unauthorized', { reason: verdict.reason });
      throw new HttpError(401, 'unauthorized');
    }
    if (signature === undefined || !replays.checkAndRemember(signature, nowSeconds)) {
      log.warn('intake.replay_rejected');
      throw new HttpError(409, 'replayed_request');
    }

    let payload: unknown;
    try {
      payload = JSON.parse(rawBody);
    } catch {
      throw new HttpError(400, 'invalid_json');
    }
    const result = analyzeDeal(payload, deps.buyers, deps.medians ? { medians: deps.medians, top: 3 } : { top: 3 });
    if (!result.ok) {
      send(res, 400, { error: 'invalid_deal', details: result.errors });
      return;
    }
    const a = result.value;
    const row = toDealRow(a);
    if (deps.sink) await deps.sink.write([row]);
    log.info('intake.accepted', { id: a.id, tier: a.scoring.tier, score: a.scoring.score });
    send(res, 200, {
      id: a.id,
      score: a.scoring.score,
      tier: a.scoring.tier,
      signals: signalCodes(a.scoring),
      arv: a.offer.arv,
      arv_source: a.offer.arv_source,
      mao: a.offer.mao,
      suggested_offer: a.offer.suggested_offer,
      recommendation: a.offer.recommendation,
      top_buyers: a.matching.matches.map((m) => ({ buyer_id: m.buyer_id, fit_score: m.fit_score })),
    });
  }

  const server = createServer((req, res) => {
    const path = (req.url ?? '/').split('?')[0];
    const run = async (): Promise<void> => {
      if (path === '/healthz') {
        if (req.method !== 'GET') throw new HttpError(405, 'method_not_allowed');
        send(res, 200, { ok: true });
        return;
      }
      if (path !== '/deals') throw new HttpError(404, 'not_found');
      if (req.method !== 'POST') throw new HttpError(405, 'method_not_allowed');
      // The socket address, not X-Forwarded-For: behind a proxy, rate-limit at the proxy instead.
      const decision = limiter.take(req.socket.remoteAddress ?? 'unknown');
      if (!decision.allowed) {
        send(res, 429, { error: 'rate_limited' }, { 'retry-after': String(decision.retryAfterSeconds) });
        req.resume();
        return;
      }
      await handleDeal(req, res);
    };
    run().catch((error: unknown) => {
      if (error instanceof HttpError) {
        send(res, error.status, { error: error.code }, error.status === 405 ? { allow: path === '/healthz' ? 'GET' : 'POST' } : {});
        return;
      }
      log.error('intake.failed', { error: error instanceof Error ? error.name : 'unknown' });
      if (!res.headersSent) send(res, 500, { error: 'internal_error' });
    });
  });
  server.requestTimeout = REQUEST_TIMEOUT_MS;
  server.headersTimeout = HEADERS_TIMEOUT_MS;
  return server;
}
