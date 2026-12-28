// HMAC-SHA256 signed webhooks with a replay window. The secret never travels with the request:
// the sender proves it knows the secret by signing `${timestamp}.${rawBody}`.
//
//   x-signature-timestamp: <unix seconds>
//   x-signature:           v1=<64 hex chars>
//
// Verify against the RAW body, before JSON parsing. Time is always passed in, never read here.
// The window alone does not stop a replay inside it: the HTTP intake also keeps a cache of seen
// signatures (src/adapters/http/replay-cache.ts).

import { createHmac, timingSafeEqual } from 'node:crypto';

export const SIGNATURE_VERSION = 'v1';
export const DEFAULT_TOLERANCE_SECONDS = 300;
export const MIN_SECRET_LENGTH = 32;
export const TIMESTAMP_HEADER = 'x-signature-timestamp';
export const SIGNATURE_HEADER = 'x-signature';

const SIGNATURE_FORMAT = /^v1=[0-9a-f]{64}$/;

function hmacHex(secret: string, timestamp: number, rawBody: string): string {
  return createHmac('sha256', secret).update(`${timestamp}.${rawBody}`).digest('hex');
}

export interface SignatureHeaders {
  readonly [TIMESTAMP_HEADER]: string;
  readonly [SIGNATURE_HEADER]: string;
}

/** Sign a request body. Serialize once and send exactly that string. */
export function signPayload(secret: string, rawBody: string, timestamp: number): SignatureHeaders {
  if (secret.length < MIN_SECRET_LENGTH) throw new Error(`webhook secret must be at least ${MIN_SECRET_LENGTH} characters`);
  if (!Number.isInteger(timestamp) || timestamp < 0) throw new Error('timestamp must be whole unix seconds');
  return {
    [TIMESTAMP_HEADER]: String(timestamp),
    [SIGNATURE_HEADER]: `${SIGNATURE_VERSION}=${hmacHex(secret, timestamp, rawBody)}`,
  };
}

export type VerifyFailure =
  | 'server secret not configured'
  | 'missing or malformed timestamp'
  | 'timestamp outside replay window'
  | 'missing or malformed signature'
  | 'signature mismatch';

export type VerifyResult = { ok: true } | { ok: false; reason: VerifyFailure };

export interface VerifyInput {
  readonly secret: string;
  readonly rawBody: string;
  readonly timestamp: string | number | undefined;
  readonly signature: string | undefined;
  /** Current time in unix seconds. */
  readonly now: number;
  readonly toleranceSeconds?: number;
}

/** Verify a signed request. Rejects old and future timestamps, compares in constant time. */
export function verifySignature(input: VerifyInput): VerifyResult {
  const { secret, rawBody, signature, now } = input;
  const tolerance = input.toleranceSeconds ?? DEFAULT_TOLERANCE_SECONDS;
  if (!secret) return { ok: false, reason: 'server secret not configured' };
  const raw = typeof input.timestamp === 'number' ? String(input.timestamp) : (input.timestamp ?? '');
  if (!/^\d{1,12}$/.test(raw)) return { ok: false, reason: 'missing or malformed timestamp' };
  const ts = Number(raw);
  if (Math.abs(now - ts) > tolerance) return { ok: false, reason: 'timestamp outside replay window' };
  if (typeof signature !== 'string' || !SIGNATURE_FORMAT.test(signature)) {
    return { ok: false, reason: 'missing or malformed signature' };
  }
  const expected = Buffer.from(hmacHex(secret, ts, rawBody), 'hex');
  const received = Buffer.from(signature.slice(SIGNATURE_VERSION.length + 1), 'hex');
  if (!timingSafeEqual(received, expected)) return { ok: false, reason: 'signature mismatch' };
  return { ok: true };
}
