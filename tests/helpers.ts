import { readFileSync } from 'node:fs';
import { normalizeDeal, type Deal } from '../src/core/deal.js';

export const SAMPLES = new URL('../examples/sample-data/', import.meta.url);
export const readSample = <T = unknown>(name: string): T => JSON.parse(readFileSync(new URL(name, SAMPLES), 'utf8')) as T;

export type RawDeal = Record<string, unknown> & { address: string };
export const deals = readSample<RawDeal[]>('deals.sample.json');
export const buyers = readSample<Record<string, unknown>[]>('buyers.sample.json');

/** Normalize a sample deal by address prefix; fails the test if it is missing or invalid. */
export function dealAt(prefix: string): Deal {
  const raw = deals.find((d) => d.address.startsWith(prefix));
  if (!raw) throw new Error(`no sample deal starts with ${prefix}`);
  const result = normalizeDeal(raw);
  if (!result.ok) throw new Error(`sample deal ${prefix} is invalid: ${result.errors.join('; ')}`);
  return result.deal;
}

export function validDeal(fields: Record<string, unknown>): Deal {
  const result = normalizeDeal({ address: '1 Example Ave', zip_code: '00101', listed_price: 300000, ...fields });
  if (!result.ok) throw new Error(result.errors.join('; '));
  return result.deal;
}

/** A test-only HMAC secret built at run time, so no secret-shaped literal is committed (F-02). */
export const TEST_SECRET = 'test-only-'.padEnd(48, 'x');
