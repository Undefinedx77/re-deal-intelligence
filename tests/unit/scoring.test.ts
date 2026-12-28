import { describe, expect, it } from 'vitest';
import { scoreDeal, signalCodes, type DealScore } from '../../src/core/scoring.js';
import { dealAt, validDeal } from '../helpers.js';

const points = (r: DealScore, signal: string) => r.breakdown.filter((b) => b.signal === signal).reduce((s, b) => s + b.points, 0);

describe('scoreDeal', () => {
  it('maximum-distress listing scores 14 and is PRIORITY (hand-computed)', () => {
    // DOM 195 → 3, 3 reductions → 3, keywords motivated/as_is/estate/condition/cash_only → 5,
    // 410k vs 620k median = 34% below → 2, vacant → 1. Total 14.
    const r = scoreDeal(dealAt('1200 Example Ave'));
    expect(points(r, 'days_on_market')).toBe(3);
    expect(points(r, 'price_reductions')).toBe(3);
    expect(r.breakdown.filter((b) => b.signal.startsWith('keyword:'))).toHaveLength(5);
    expect(points(r, 'below_median')).toBe(2);
    expect(points(r, 'vacant')).toBe(1);
    expect(r.score).toBe(14);
    expect(r.tier).toBe('PRIORITY');
  });

  it('score 8 is the PRIORITY boundary', () => {
    const r = scoreDeal(dealAt('455 Placeholder Ln'));
    expect([r.score, r.tier, r.priority]).toEqual([8, 'PRIORITY', true]);
  });

  it('score 7 is WATCH and 3 is PASS', () => {
    expect(scoreDeal(dealAt('2301 Mock Rd')).tier).toBe('WATCH');
    expect(scoreDeal(dealAt('78 Sample Ct')).tier).toBe('PASS');
  });

  it('negated vacancy ("Not vacant") earns no vacancy point', () => {
    const r = scoreDeal(dealAt('78 Sample Ct'));
    expect(points(r, 'vacant')).toBe(0);
    expect(r.score).toBe(3);
  });

  it('"as is" without a hyphen still matches the as-is group', () => {
    expect(signalCodes(scoreDeal(dealAt('2301 Mock Rd')))).toContain('keyword:as_is+1');
  });

  it('"Lockbox" alone is not treated as vacancy', () => {
    expect(points(scoreDeal(dealAt('560 Demo Pl')), 'vacant')).toBe(0);
  });

  it('flags missing description and sqft instead of scoring them silently', () => {
    const r = scoreDeal(dealAt('88 Fictional St'));
    expect(r.flags.some((f) => f.startsWith('missing_description'))).toBe(true);
    expect(r.flags.some((f) => f.startsWith('missing_sqft'))).toBe(true);
    expect(scoreDeal(validDeal({})).flags.some((f) => f.startsWith('missing_median'))).toBe(true);
  });

  it('caps price reductions at 3 points', () => {
    expect(points(scoreDeal(dealAt('14 Synthetic Dr')), 'price_reductions')).toBe(3);
  });

  it('never exceeds 15 even when every signal fires', () => {
    const r = scoreDeal(
      validDeal({
        listed_price: 100_000, days_on_market: 400, price_reductions: 9, neighborhood_median_price: 600_000,
        listing_description: 'Motivated. Sold as-is. Probate. Relocating. Fixer. Cash only. Vacant.',
      }),
    );
    expect([r.score, r.max_score]).toEqual([15, 15]);
  });

  it('a listing priced above the median earns no price points', () => {
    expect(points(scoreDeal(dealAt('3307 Testing Blvd')), 'below_median')).toBe(0);
  });

  it('DOM bands: 59 → 0, 60 → 1, 120 → 2, 180 → 3', () => {
    expect([59, 60, 120, 180].map((d) => points(scoreDeal(validDeal({ days_on_market: d })), 'days_on_market'))).toEqual([0, 1, 2, 3]);
  });

  it('median discount: exactly 20% earns 2, 19% earns 1', () => {
    expect(points(scoreDeal(validDeal({ listed_price: 80_000, neighborhood_median_price: 100_000 })), 'below_median')).toBe(2);
    expect(points(scoreDeal(validDeal({ listed_price: 81_000, neighborhood_median_price: 100_000 })), 'below_median')).toBe(1);
  });

  it('every point is explained', () => {
    const r = scoreDeal(dealAt('1200 Example Ave'));
    expect(r.breakdown.reduce((s, b) => s + b.points, 0)).toBe(r.score);
    expect(r.breakdown.every((b) => b.detail.length > 0)).toBe(true);
  });
});
