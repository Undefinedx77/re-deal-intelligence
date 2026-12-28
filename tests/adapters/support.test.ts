import { describe, expect, it, vi } from 'vitest';
import { createLogger, redact } from '../../src/adapters/log.js';
import { backoffDelay, withRetry } from '../../src/adapters/retry.js';
import { RateLimiter } from '../../src/adapters/http/rate-limit.js';
import { ReplayCache } from '../../src/adapters/http/replay-cache.js';
import { ConfigError, loadClientConfig, loadServerConfig } from '../../src/config/load.js';
import { TEST_SECRET } from '../helpers.js';

describe('logger', () => {
  it('redacts personal and secret keys at any depth', () => {
    expect(redact({ id: 'd1', email: 'a@b.example.com', buyer: { name: 'X LLC', phone: '1' }, list: [{ address: 'y' }], secret: 's' })).toEqual({
      id: 'd1', email: '[redacted]', buyer: { name: '[redacted]', phone: '[redacted]' }, list: [{ address: '[redacted]' }], secret: '[redacted]',
    });
  });

  it('writes one JSON line per event at or above the level', () => {
    const lines: string[] = [];
    const log = createLogger({ level: 'info', write: (l) => lines.push(l), now: () => new Date(0) });
    log.debug('hidden');
    log.info('intake.accepted', { id: 'd1', listing_description: 'private text' });
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0] ?? '')).toEqual({ time: '1970-01-01T00:00:00.000Z', level: 'info', event: 'intake.accepted', id: 'd1', listing_description: '[redacted]' });
  });

  it('cuts off very deep objects', () => {
    let deep: Record<string, unknown> = { v: 1 };
    for (let i = 0; i < 10; i += 1) deep = { child: deep };
    expect(JSON.stringify(redact(deep))).toContain('[truncated]');
  });
});

describe('retry with full jitter', () => {
  it('delay is random between 0 and the capped exponential', () => {
    expect([1, 2, 3, 4, 10].map((a) => backoffDelay(a, 100, 1000, () => 0.999))).toEqual([99, 199, 399, 799, 999]);
    expect(backoffDelay(5, 100, 1000, () => 0)).toBe(0);
  });

  it('retries until success, sleeping the computed delay', async () => {
    const sleeps: number[] = [];
    const fn = vi.fn().mockRejectedValueOnce(new Error('a')).mockRejectedValueOnce(new Error('b')).mockResolvedValue('ok');
    const out = await withRetry(fn, { attempts: 5, baseMs: 100, maxMs: 1000, random: () => 0.5, sleep: async (ms) => void sleeps.push(ms), shouldRetry: () => true });
    expect(out).toBe('ok');
    expect(sleeps).toEqual([50, 100]);
  });

  it('honors a delay from shouldRetry (capped) and stops when told to', async () => {
    const sleeps: number[] = [];
    const fn = vi.fn().mockRejectedValueOnce(new Error('later')).mockRejectedValue(new Error('fatal'));
    await expect(
      withRetry(fn, { attempts: 5, baseMs: 100, maxMs: 1000, sleep: async (ms) => void sleeps.push(ms), shouldRetry: (e) => ((e as Error).message === 'later' ? 5000 : false) }),
    ).rejects.toThrow('fatal');
    expect(sleeps).toEqual([1000]);
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it('gives up after the last attempt', async () => {
    const fn = vi.fn().mockRejectedValue(new Error('down'));
    await expect(withRetry(fn, { attempts: 3, baseMs: 1, maxMs: 1, sleep: async () => {}, shouldRetry: () => true })).rejects.toThrow('down');
    expect(fn).toHaveBeenCalledTimes(3);
  });
});

describe('rate limiter (token bucket, injected clock)', () => {
  it('allows the burst, then refuses with Retry-After, then refills', () => {
    let now = 0;
    const limiter = new RateLimiter({ perMinute: 60, burst: 3, now: () => now });
    expect([1, 2, 3].map(() => limiter.take('ip').allowed)).toEqual([true, true, true]);
    expect(limiter.take('ip')).toEqual({ allowed: false, retryAfterSeconds: 1 });
    expect(limiter.take('other').allowed).toBe(true);
    now = 1000;
    expect(limiter.take('ip').allowed).toBe(true);
  });

  it('bounds memory by evicting the least recently seen key', () => {
    const limiter = new RateLimiter({ perMinute: 1, burst: 1, now: () => 0, maxKeys: 2 });
    limiter.take('a');
    limiter.take('b');
    limiter.take('c'); // evicts a
    expect(limiter.take('a').allowed).toBe(true); // fresh bucket again
  });
});

describe('replay cache (F-05)', () => {
  it('rejects a signature seen inside the window and forgets it after', () => {
    const cache = new ReplayCache(300);
    expect(cache.checkAndRemember('sig-a', 1000)).toBe(true);
    expect(cache.checkAndRemember('sig-a', 1100)).toBe(false);
    expect(cache.checkAndRemember('sig-b', 1100)).toBe(true);
    expect(cache.checkAndRemember('sig-a', 1601)).toBe(true); // expired: older than 2 × window
    expect(cache.size).toBe(2); // sig-b (still live) and sig-a (re-added)
  });

  it('caps its size', () => {
    const cache = new ReplayCache(300, 2);
    ['a', 'b', 'c'].forEach((s) => cache.checkAndRemember(s, 0));
    expect(cache.size).toBe(2);
  });
});

describe('config (fail fast, no fallback secret)', () => {
  it('refuses to start without a secret, and says how to make one', () => {
    expect(() => loadServerConfig({})).toThrow(ConfigError);
    expect(() => loadServerConfig({ RDI_WEBHOOK_SECRET: '' })).toThrow(/RDI_WEBHOOK_SECRET/);
    expect(() => loadServerConfig({ RDI_WEBHOOK_SECRET: 'short' })).toThrow(/openssl rand -hex 32/);
  });

  it('never echoes the secret value in the error', () => {
    try {
      loadServerConfig({ RDI_WEBHOOK_SECRET: 'tooshortvalue' });
    } catch (error) {
      expect(String((error as Error).message)).not.toContain('tooshortvalue');
    }
  });

  it('applies documented defaults and coerces numbers', () => {
    expect(loadServerConfig({ RDI_WEBHOOK_SECRET: TEST_SECRET, RDI_PORT: '9000' })).toMatchObject({ RDI_HOST: '127.0.0.1', RDI_PORT: 9000, RDI_MAX_BODY_BYTES: 65_536 });
  });

  it('rejects bad numbers', () => {
    expect(() => loadServerConfig({ RDI_WEBHOOK_SECRET: TEST_SECRET, RDI_PORT: '70000' })).toThrow(/RDI_PORT/);
    expect(() => loadServerConfig({ RDI_WEBHOOK_SECRET: TEST_SECRET, RDI_RATE_LIMIT_BURST: 'lots' })).toThrow(/RDI_RATE_LIMIT_BURST/);
  });

  it('client config needs only the secret', () => {
    expect(loadClientConfig({ RDI_WEBHOOK_SECRET: TEST_SECRET })).toEqual({ RDI_WEBHOOK_SECRET: TEST_SECRET });
  });
});
