import { describe, expect, it } from 'vitest';
import { calculateOffer, estimateRepairLevel } from '../../src/core/offer.js';
import { dealAt, deals, validDeal } from '../helpers.js';
import { normalizeDeal } from '../../src/core/deal.js';

describe('calculateOffer', () => {
  it('600k ARV, medium rehab on 1,500 sqft, 10k fee (hand-computed)', () => {
    // 600,000 × 0.70 = 420,000 − 45,000 repairs − 10,000 fee = 365,000 MAO
    // 365,000 × 0.95 = 346,750 → rounded down to 346,500
    const o = calculateOffer(validDeal({ listed_price: 340_000, sqft: 1500, arv: 600_000, listing_description: 'Needs TLC.' }));
    expect(o).toMatchObject({ repairs: 45_000, mao: 365_000, suggested_offer: 346_500, buyer_price: 356_500, recommendation: 'STRONG' });
  });

  it('provided ARV and heavy rehab (hand-computed)', () => {
    // 560,000 × 0.70 = 392,000 − (55 × 1,600 = 88,000) − 10,000 = 294,000; × 0.95 = 279,300 → 279,000
    const o = calculateOffer(dealAt('401 Placeholder Ave'));
    expect(o).toMatchObject({ arv_source: 'provided', repair_level: 'heavy', mao: 294_000, suggested_offer: 279_000, recommendation: 'LONG_SHOT' });
  });

  it('comps ARV with a provided repair estimate (hand-computed)', () => {
    // 330 × 1,750 = 577,500 × 0.70 = 404,250 − 40,000 − 10,000 = 354,250 → MAO 354,200; × 0.95 = 336,490 → 336,000
    const o = calculateOffer(dealAt('72 Example Ave'));
    expect(o).toMatchObject({ arv: 577_500, arv_source: 'comps', arv_confidence: 'medium', repairs: 40_000, mao: 354_200, suggested_offer: 336_000 });
  });

  it('honors a custom assignment fee (hand-computed)', () => {
    // 520,000 × 0.70 = 364,000 − (15 × 1,400 = 21,000) − 15,000 = 328,000; × 0.95 = 311,600 → 311,500
    const o = calculateOffer(dealAt('19 Sample Loop'));
    expect(o).toMatchObject({ assignment_fee: 15_000, mao: 328_000, suggested_offer: 311_500, buyer_price: 326_500, recommendation: 'STRONG' });
  });

  it('list price between suggested offer and MAO is WORKABLE', () => {
    const o = calculateOffer(dealAt('14 Synthetic Dr'));
    expect(o.listed_price).toBeGreaterThan(o.suggested_offer);
    expect(o.listed_price).toBeLessThanOrEqual(o.mao);
    expect(o.recommendation).toBe('WORKABLE');
  });

  it('list price within 15% above MAO is NEGOTIATE (hand-computed boundary)', () => {
    // ARV 500,000 light rehab on 1,000 sqft: 350,000 − 15,000 − 10,000 = MAO 325,000.
    // (382,352 − 325,000) / 382,352 = 14.9996% → NEGOTIATE; 382,353 is just over 15% → LONG_SHOT.
    const base = { arv: 500_000, sqft: 1000 };
    expect(calculateOffer(validDeal({ ...base, listed_price: 382_352 })).recommendation).toBe('NEGOTIATE');
    expect(calculateOffer(validDeal({ ...base, listed_price: 382_353 })).recommendation).toBe('LONG_SHOT');
  });

  it('suggested offer never exceeds MAO for any sample', () => {
    for (const raw of deals) {
      const o = calculateOffer(normalizeDeal(raw).deal);
      expect(o.suggested_offer, raw.address).toBeLessThanOrEqual(o.mao);
    }
  });

  it('a median-proxy ARV always carries a warning', () => {
    const o = calculateOffer(dealAt('1200 Example Ave'));
    expect(o.arv_confidence).toBe('low');
    expect(o.warnings.some((w) => w.includes('pull real comps'))).toBe(true);
  });

  it('no ARV source means not viable, MAO 0 and PASS', () => {
    const o = calculateOffer(validDeal({ listed_price: 200_000 }));
    expect(o).toMatchObject({ viable: false, mao: 0, suggested_offer: 0, arv_source: 'none', recommendation: 'PASS' });
  });

  it('missing sqft uses the 1,500 sqft default and says so', () => {
    const o = calculateOffer(validDeal({ arv: 400_000 }));
    expect(o.repairs).toBe(15 * 1500);
    expect(o.warnings.some((w) => w.includes('sqft missing'))).toBe(true);
  });
});

describe('estimateRepairLevel', () => {
  it('heavy beats medium; negation is respected', () => {
    expect(estimateRepairLevel('Fixer with fire damage').level).toBe('heavy');
    expect(estimateRepairLevel('Needs TLC').level).toBe('medium');
    expect(estimateRepairLevel('No TLC needed, move-in ready').level).toBe('light');
    expect(estimateRepairLevel('Solid foundation, new gutters').level).toBe('light');
  });
});
