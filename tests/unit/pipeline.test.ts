import { describe, expect, it } from 'vitest';
import { analyzeDeal, dealId, DEAL_ROW_COLUMNS, rankDeals, toDealRow, type AnalyzedDeal } from '../../src/core/pipeline.js';
import { buyers, deals } from '../helpers.js';

const analyzed = deals.map((raw) => {
  const r = analyzeDeal(raw, buyers, { top: 3 });
  if (!r.ok) throw new Error('sample invalid');
  return r.value;
});

describe('pipeline', () => {
  it('returns validation errors instead of a result', () => {
    expect(analyzeDeal({ address: '' }, buyers)).toMatchObject({ ok: false });
  });

  it('uses the medians table when the payload has no median', () => {
    const raw = { ...deals[0], neighborhood_median_price: 0 };
    const r = analyzeDeal(raw, [], { medians: { '00101': 620_000 } });
    expect(r.ok && r.value.deal.neighborhood_median_price).toBe(620_000);
  });

  it('ids are stable under case and spacing changes and differ across ZIPs', () => {
    expect(dealId({ address: '1 Example  Ave', zip_code: '00101' })).toBe(dealId({ address: '1 EXAMPLE ave', zip_code: '00101' }));
    expect(dealId({ address: '1 Example Ave', zip_code: '00101' })).not.toBe(dealId({ address: '1 Example Ave', zip_code: '00102' }));
  });

  it('ranks by score, then by the smaller gap to list price, then address', () => {
    const ranked = rankDeals(analyzed);
    const scores = ranked.map((a) => a.scoring.score);
    expect(scores).toEqual([...scores].sort((a, b) => b - a));
    const eights = ranked.filter((a) => a.scoring.score === 8).map((a) => a.offer.gap_to_list);
    expect(eights).toEqual([...eights].sort((a, b) => a - b));
    const tied = rankDeals([analyzed[0], { ...analyzed[0], deal: { ...analyzed[0]?.deal, address: '0 First St' } }] as AnalyzedDeal[]);
    expect(tied[0]?.deal.address).toBe('0 First St');
  });

  it('flattens to a row with every column and no buyer contact details', () => {
    const row = toDealRow(analyzed[0] as AnalyzedDeal);
    expect(Object.keys(row)).toEqual(DEAL_ROW_COLUMNS);
    expect(row.top_buyers).toBe('buyer-001 (99); buyer-003 (83)');
    expect(JSON.stringify(row)).not.toContain('@');
  });
});
