// Deal model: coerce a raw payload (scraper, CSV row, manual entry or HTTP body) into a typed Deal,
// then check its invariants with zod. Field names stay snake_case because they are the wire format
// shared with the data model and the golden results (docs/DECISIONS.md, ADR-004).

import { z } from 'zod';
import { cleanString, toNumber } from './shared.js';

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:';
  } catch {
    return false;
  }
}

// Keys are in the order errors should be reported.
export const DealSchema = z.object({
  address: z.string().min(1, 'address is required'),
  zip_code: z.string().regex(/^\d{5}$/, 'zip_code must be 5 digits'),
  listed_price: z.number().positive('listed_price must be a positive number'),
  sqft: z.number().nonnegative('sqft cannot be negative'),
  property_url: z.string().refine((v) => v === '' || isHttpUrl(v), 'property_url must be an http(s) URL'),
  days_on_market: z.number().int().nonnegative(),
  price_reductions: z.number().int().nonnegative(),
  listing_description: z.string(),
  bedrooms: z.number(),
  bathrooms: z.number(),
  neighborhood_median_price: z.number(),
  arv: z.number(),
  comp_price_per_sqft: z.number(),
  repair_estimate: z.number(),
  assignment_fee: z.number(),
  mode: z.string(),
  source: z.string(),
});

export type Deal = z.infer<typeof DealSchema>;

export type NormalizeResult = { ok: true; deal: Deal; errors: [] } | { ok: false; deal: Deal; errors: string[] };

function asRecord(raw: unknown): Record<string, unknown> {
  return raw !== null && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
}

/**
 * Coerce every field (numbers become numbers, 0 when missing) and validate.
 * The description is never truncated. `deal` is always returned so callers can report on it,
 * but only use it for scoring when `ok` is true.
 */
export function normalizeDeal(raw: unknown): NormalizeResult {
  const input = asRecord(raw);
  const zip = input['zip_code'];
  const deal: Deal = {
    address: cleanString(input['address']),
    zip_code: typeof zip === 'string' || typeof zip === 'number' ? String(zip).trim() : '',
    listed_price: toNumber(input['listed_price']),
    sqft: toNumber(input['sqft']),
    property_url: cleanString(input['property_url']),
    days_on_market: Math.max(0, Math.round(toNumber(input['days_on_market']))),
    price_reductions: Math.max(0, Math.round(toNumber(input['price_reductions']))),
    listing_description: typeof input['listing_description'] === 'string' ? input['listing_description'] : '',
    bedrooms: toNumber(input['bedrooms']),
    bathrooms: toNumber(input['bathrooms']),
    neighborhood_median_price: toNumber(input['neighborhood_median_price']),
    arv: toNumber(input['arv']),
    comp_price_per_sqft: toNumber(input['comp_price_per_sqft']),
    repair_estimate: toNumber(input['repair_estimate']),
    assignment_fee: toNumber(input['assignment_fee']),
    mode: cleanString(input['mode']) || 'manual',
    source: cleanString(input['source']) || 'Manual Entry',
  };

  const parsed = DealSchema.safeParse(deal);
  if (parsed.success) return { ok: true, deal, errors: [] };
  return { ok: false, deal, errors: parsed.error.issues.map((issue) => issue.message) };
}

export interface MarketMedians {
  readonly [zip: string]: number;
}

/**
 * Fill in `neighborhood_median_price` from a ZIP → median table when the payload has none.
 * A value already on the payload always wins.
 */
export function withMedian(raw: unknown, medians: MarketMedians): Record<string, unknown> {
  const input = { ...asRecord(raw) };
  const zip = String(input['zip_code'] ?? '').trim();
  const median = medians[zip];
  if (toNumber(input['neighborhood_median_price']) <= 0 && median !== undefined && median > 0) {
    input['neighborhood_median_price'] = median;
  }
  return input;
}
