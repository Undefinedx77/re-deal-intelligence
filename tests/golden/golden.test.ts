// Golden parity: the TypeScript port must reproduce the reference pack's expected results exactly.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { analyzeDeal } from '../../src/core/pipeline.js';
import { signalCodes } from '../../src/core/scoring.js';
import type { Recommendation } from '../../src/core/offer.js';
import { buyers, deals, SAMPLES } from '../helpers.js';

// SHA-256 of the reference file at copy time. A change here means the golden data drifted. scan:allow (public file hash)
const GOLDEN_SHA256 = 'e241b7d222cdb9d269238ec0c04e07307984f516d92b534265db84517d93df1b'; // scan:allow

const bytes = readFileSync(new URL('expected-results.json', SAMPLES));
const golden = JSON.parse(bytes.toString('utf8')) as { deals: Record<string, unknown>[] };

// The golden file stores the first word of the reference text ("LONG SHOT" → "LONG").
const GOLDEN_CODE: Record<string, Recommendation> = { STRONG: 'STRONG', WORKABLE: 'WORKABLE', NEGOTIATE: 'NEGOTIATE', LONG: 'LONG_SHOT', PASS: 'PASS' };

describe('golden parity with the reference pack', () => {
  it('expected-results.json is the pinned copy', () => {
    expect(createHash('sha256').update(bytes).digest('hex')).toBe(GOLDEN_SHA256);
  });

  it('covers all 12 sample deals', () => {
    expect(golden.deals).toHaveLength(12);
    expect(deals).toHaveLength(12);
  });

  it.each(deals.map((raw, i) => [raw.address, i] as const))('%s matches every golden field', (_, i) => {
    const result = analyzeDeal(deals[i], buyers, { top: 3 });
    if (!result.ok) throw new Error(result.errors.join('; '));
    const { deal, scoring, offer, matching } = result.value;
    const want = golden.deals[i] ?? {};
    expect({
      address: deal.address,
      score: scoring.score,
      tier: scoring.tier,
      signals: signalCodes(scoring),
      arv: offer.arv,
      arv_source: offer.arv_source,
      repair_level: offer.repair_level,
      repairs: offer.repairs,
      mao: offer.mao,
      suggested_offer: offer.suggested_offer,
      recommendation: offer.recommendation,
      top_buyers: matching.matches.map((m) => ({ buyer_id: m.buyer_id, fit_score: m.fit_score })),
    }).toStrictEqual({ ...want, recommendation: GOLDEN_CODE[String(want['recommendation'])] });
  });

  it('the samples cover every tier and every non-PASS recommendation', () => {
    expect([...new Set(golden.deals.map((d) => d['tier']))].sort()).toEqual(['PASS', 'PRIORITY', 'WATCH']);
    expect([...new Set(golden.deals.map((d) => d['recommendation']))].sort()).toEqual(['LONG', 'NEGOTIATE', 'STRONG', 'WORKABLE']);
  });
});
