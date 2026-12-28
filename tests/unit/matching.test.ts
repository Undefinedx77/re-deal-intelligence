import { describe, expect, it } from 'vitest';
import { matchBuyers, normalizeBuyer } from '../../src/core/matching.js';
import { calculateOffer } from '../../src/core/offer.js';
import { buyers, dealAt } from '../helpers.js';

describe('matchBuyers', () => {
  it('applies hard filters and says why each buyer was rejected', () => {
    const deal = dealAt('2301 Mock Rd'); // 00104, heavy rehab, 3 beds
    const r = matchBuyers(deal, calculateOffer(deal), buyers);
    expect(r.matches.map((m) => m.buyer_id)).toEqual(['buyer-006']);
    const reasons = Object.fromEntries(r.rejected.map((x) => [x.buyer_id, x.reasons.join('; ')]));
    expect(reasons['buyer-001']).toMatch(/does not buy in 00104/);
    expect(reasons['buyer-002']).toMatch(/heavy rehab exceeds medium tolerance/);
    expect(reasons['buyer-005']).toMatch(/inactive/);
  });

  it('fit score (hand-computed): 1200 Example Ave → buyer-001 = 99', () => {
    // buyer price 355,500 + 10,000 = 365,500; headroom (450,000 − 365,500) / 450,000 = 18.8% → 19
    // 6 closed deals × 3 = 18 → capped 15; flip buyer on medium rehab +10; explicit ZIP +5; base 50 → 99
    const deal = dealAt('1200 Example Ave');
    const top = matchBuyers(deal, calculateOffer(deal), buyers).matches[0];
    expect(top).toMatchObject({ buyer_id: 'buyer-001', fit_score: 99 });
    expect(top?.fit).toEqual(['price headroom +19', '6 closed deals +15', 'flip buyer for medium rehab +10', 'targets 00101 +5']);
  });

  it('rejects on price and bedrooms', () => {
    const deal = dealAt('455 Placeholder Ln'); // 4 beds, buyer price 329,500
    const r = matchBuyers({ ...deal, bedrooms: 2 }, calculateOffer(deal), buyers);
    const reasons = Object.fromEntries(r.rejected.map((x) => [x.buyer_id, x.reasons.join('; ')]));
    expect(reasons['buyer-001']).toMatch(/2 beds below minimum 3/);
    const pricey = matchBuyers(deal, { ...calculateOffer(deal), buyer_price: 700_000 }, buyers);
    expect(pricey.rejected.find((x) => x.buyer_id === 'buyer-003')?.reasons).toContain('price 700000 above max 600000');
  });

  it('respects --top and reports the eligible total', () => {
    const deal = dealAt('990 Fixture Way');
    const r = matchBuyers(deal, calculateOffer(deal), buyers, { top: 1 });
    expect(r.matches).toHaveLength(1);
    expect(r.total_eligible).toBe(3);
  });

  it('rental buyers get the strategy bonus on light rehab', () => {
    const deal = dealAt('19 Sample Loop');
    const rental = matchBuyers(deal, calculateOffer(deal), buyers).matches.find((m) => m.buyer_id === 'buyer-002');
    expect(rental?.fit).toContain('rental buyer for light rehab +10');
  });
});

describe('normalizeBuyer', () => {
  it('normalizes CSV strings', () => {
    const b = normalizeBuyer({ id: 7, name: ' X LLC ', zips: '00101; 00102', strategies: 'Flip|Rental', active: 'false', closed_deals: '2' });
    expect(b).toMatchObject({ id: '7', name: 'X LLC', zips: ['00101', '00102'], strategies: ['flip', 'rental'], active: false, closed_deals: 2 });
  });

  it('reads the data model\'s Yes/No and defaults unknown rehab levels to medium', () => {
    expect(normalizeBuyer({ active: 'No' }).active).toBe(false);
    expect(normalizeBuyer({ active: 'Yes' }).active).toBe(true);
    expect(normalizeBuyer({ max_repair_level: 'extreme' }).max_repair_level).toBe('medium');
    expect(normalizeBuyer(null)).toMatchObject({ id: '', email: null, zips: [] });
  });
});
