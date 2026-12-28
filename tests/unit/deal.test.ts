import { describe, expect, it } from 'vitest';
import { normalizeDeal, withMedian } from '../../src/core/deal.js';
import { dealAt, readSample } from '../helpers.js';

const invalid = readSample<{ deals: { case: string; payload: unknown; expect_error: string }[] }>('invalid-payloads.json');

describe('normalizeDeal', () => {
  it.each(invalid.deals.map((d) => [d.case, d] as const))('rejects invalid deal: %s', (_, item) => {
    const result = normalizeDeal(item.payload);
    expect(result.ok).toBe(false);
    expect(result.errors.some((e) => e.includes(item.expect_error))).toBe(true);
  });

  it('coerces string numbers from CSV imports ("$449,900", "1,420")', () => {
    const deal = dealAt('560 Demo Pl');
    expect(deal.listed_price).toBe(449_900);
    expect(deal.sqft).toBe(1420);
    expect(deal.days_on_market).toBe(143);
    expect(deal.bedrooms).toBe(3);
  });

  it('reports every problem, in field order', () => {
    expect(normalizeDeal({ sqft: -5 }).errors).toEqual([
      'address is required',
      'zip_code must be 5 digits',
      'listed_price must be a positive number',
      'sqft cannot be negative',
    ]);
  });

  it('treats a non-object payload as empty', () => {
    for (const payload of [null, 'text', 42, ['a']]) expect(normalizeDeal(payload).ok).toBe(false);
  });

  it('accepts a numeric ZIP and defaults mode and source', () => {
    const result = normalizeDeal({ address: '1 Example Ave', zip_code: 10101, listed_price: 1 });
    expect(result.ok).toBe(true);
    expect(result.deal).toMatchObject({ zip_code: '10101', mode: 'manual', source: 'Manual Entry' });
  });

  it.each(['javascript:alert(1)', 'ftp://listings.example.com/1', 'not a url', '=HYPERLINK("x")'])('rejects property_url %j (F-07)', (url) => {
    const result = normalizeDeal({ address: '1 Example Ave', zip_code: '00101', listed_price: 1, property_url: url });
    expect(result.errors).toContain('property_url must be an http(s) URL');
  });

  it('never truncates the description', () => {
    const long = 'motivated '.repeat(2000);
    expect(normalizeDeal({ address: 'x', zip_code: '00101', listed_price: 1, listing_description: long }).deal.listing_description).toHaveLength(long.length);
  });
});

describe('withMedian', () => {
  const medians = { '00101': 620_000 };

  it('fills a missing median from the ZIP table', () => {
    expect(withMedian({ zip_code: '00101' }, medians)['neighborhood_median_price']).toBe(620_000);
  });

  it('never overrides a median on the payload, and ignores unknown ZIPs', () => {
    expect(withMedian({ zip_code: '00101', neighborhood_median_price: 1 }, medians)['neighborhood_median_price']).toBe(1);
    expect(withMedian({ zip_code: '00199' }, medians)['neighborhood_median_price']).toBeUndefined();
  });
});
