import { describe, expect, it } from 'vitest';
import { signPayload, verifySignature } from '../../src/core/signing.js';
import { TEST_SECRET } from '../helpers.js';

const body = JSON.stringify({ address: '1 Example Ave', zip_code: '00101', listed_price: 300_000 });
const T = 1_800_000_000;
const signed = () => signPayload(TEST_SECRET, body, T);
const verify = (over: Partial<Parameters<typeof verifySignature>[0]> = {}) => {
  const h = signed();
  return verifySignature({ secret: TEST_SECRET, rawBody: body, timestamp: h['x-signature-timestamp'], signature: h['x-signature'], now: T + 10, ...over });
};

describe('HMAC webhook signing', () => {
  it('a valid signature verifies', () => expect(verify()).toEqual({ ok: true }));

  it('a tampered body is rejected', () => {
    expect(verify({ rawBody: body.replace('300000', '100000') })).toEqual({ ok: false, reason: 'signature mismatch' });
  });

  it('a tampered timestamp is rejected', () => {
    expect(verify({ timestamp: String(T + 1) })).toEqual({ ok: false, reason: 'signature mismatch' });
  });

  it('a replay after the 5-minute window is rejected; the edge is inclusive', () => {
    expect(verify({ now: T + 300 })).toEqual({ ok: true });
    expect(verify({ now: T + 301 })).toEqual({ ok: false, reason: 'timestamp outside replay window' });
  });

  it('a timestamp from the future is rejected', () => {
    expect(verify({ now: T - 301 })).toEqual({ ok: false, reason: 'timestamp outside replay window' });
  });

  it('a wrong secret is rejected', () => {
    expect(verify({ secret: `${TEST_SECRET}x` })).toEqual({ ok: false, reason: 'signature mismatch' });
  });

  it.each([
    ['missing', undefined],
    ['no version', 'abc'],
    ['short hex', 'v1=00'],
    ['non-hex characters (F-06)', `v1=${'z'.repeat(64)}`],
    ['uppercase hex', `v1=${'A'.repeat(64)}`],
    ['wrong version', `v2=${'0'.repeat(64)}`],
  ])('a malformed signature header (%s) is rejected', (_, signature) => {
    expect(verify({ signature })).toEqual({ ok: false, reason: 'missing or malformed signature' });
  });

  it.each([[undefined], [''], ['12.5'], ['-1'], ['abc'], ['1e9']])('a malformed timestamp %j is rejected', (timestamp) => {
    expect(verify({ timestamp })).toEqual({ ok: false, reason: 'missing or malformed timestamp' });
  });

  it('an unset server secret is rejected before anything else', () => {
    expect(verify({ secret: '' })).toEqual({ ok: false, reason: 'server secret not configured' });
  });

  it('refuses short secrets and bad timestamps when signing', () => {
    expect(() => signPayload('short', body, T)).toThrow(/at least 32/);
    expect(() => signPayload(TEST_SECRET, body, 1.5)).toThrow(/whole unix seconds/);
  });

  it('accepts a numeric timestamp', () => {
    expect(verify({ timestamp: T })).toEqual({ ok: true });
  });
});
