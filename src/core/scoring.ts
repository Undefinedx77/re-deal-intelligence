// Distress score (0–15). Deterministic on purpose: plain code, not a model, so the same listing
// always gets the same score and every point can be explained (docs/DECISIONS.md, ADR-001).

import type { Deal } from './deal.js';
import { findTerms, hasTerm } from './shared.js';

export type Tier = 'PRIORITY' | 'WATCH' | 'PASS';

export interface DealScoringConfig {
  readonly maxScore: number;
  readonly tiers: { readonly priority: number; readonly watch: number };
  readonly domBands: readonly { readonly min: number; readonly points: number }[];
  readonly reductionCap: number;
  readonly keywordGroups: Readonly<Record<string, readonly string[]>>;
  readonly keywordCap: number;
  readonly vacantTerms: readonly string[];
  readonly medianDiscount: { readonly deepThreshold: number; readonly anyPoints: number; readonly deepPoints: number };
}

export const DEAL_SCORING_CONFIG: DealScoringConfig = {
  maxScore: 15,
  tiers: { priority: 8, watch: 5 }, // 8+ PRIORITY, 5–7 WATCH, 0–4 PASS
  domBands: [
    { min: 180, points: 3 },
    { min: 120, points: 2 },
    { min: 60, points: 1 },
  ],
  reductionCap: 3,
  keywordGroups: {
    motivated: ['motivated', 'must sell', 'bring all offers', 'bring offers', 'priced to sell'],
    as_is: ['as-is', 'sold as-is', 'no repairs will be made'],
    estate: ['estate sale', 'probate', 'trust sale', 'inherited', 'court approval'],
    relocation: ['relocation', 'relocating', 'job transfer', 'moving out of state'],
    condition: ['fixer', 'fixer upper', 'tlc', 'handyman', 'needs work', 'investor special', 'contractor special'],
    cash_only: ['cash only', 'cash offers only', 'will not qualify for financing'],
  },
  keywordCap: 6,
  vacantTerms: ['vacant', 'unoccupied', 'no tenants', 'empty house'],
  medianDiscount: { deepThreshold: 0.2, anyPoints: 1, deepPoints: 2 },
};

export interface ScoreLine {
  readonly signal: string;
  readonly points: number;
  readonly detail: string;
}

export interface DealScore {
  readonly score: number;
  readonly max_score: number;
  readonly tier: Tier;
  readonly priority: boolean;
  readonly breakdown: readonly ScoreLine[];
  readonly flags: readonly string[];
}

/** Score a validated deal. Returns the total, the tier and one line per point awarded. */
export function scoreDeal(deal: Deal, config: DealScoringConfig = DEAL_SCORING_CONFIG): DealScore {
  const breakdown: ScoreLine[] = [];
  const text = deal.listing_description;

  const domBand = config.domBands.find((band) => deal.days_on_market >= band.min);
  if (domBand) {
    breakdown.push({ signal: 'days_on_market', points: domBand.points, detail: `${deal.days_on_market} days on market` });
  }

  const reductionPoints = Math.min(deal.price_reductions, config.reductionCap);
  if (reductionPoints > 0) {
    breakdown.push({ signal: 'price_reductions', points: reductionPoints, detail: `${deal.price_reductions} price reduction(s)` });
  }

  let keywordPoints = 0;
  for (const [group, terms] of Object.entries(config.keywordGroups)) {
    const hits = findTerms(text, terms);
    if (hits.length > 0 && keywordPoints < config.keywordCap) {
      keywordPoints += 1;
      breakdown.push({ signal: `keyword:${group}`, points: 1, detail: `matched "${hits[0] ?? ''}"` });
    }
  }

  if (deal.neighborhood_median_price > 0 && deal.listed_price > 0) {
    const discount = (deal.neighborhood_median_price - deal.listed_price) / deal.neighborhood_median_price;
    const detail = `${Math.round(discount * 100)}% below neighborhood median`;
    if (discount >= config.medianDiscount.deepThreshold) {
      breakdown.push({ signal: 'below_median', points: config.medianDiscount.deepPoints, detail });
    } else if (discount > 0) {
      breakdown.push({ signal: 'below_median', points: config.medianDiscount.anyPoints, detail });
    }
  }

  if (config.vacantTerms.some((term) => hasTerm(text, term))) {
    breakdown.push({ signal: 'vacant', points: 1, detail: 'vacancy signal in description' });
  }

  const score = Math.min(config.maxScore, breakdown.reduce((sum, line) => sum + line.points, 0));
  const tier: Tier = score >= config.tiers.priority ? 'PRIORITY' : score >= config.tiers.watch ? 'WATCH' : 'PASS';

  const flags: string[] = [];
  if (!deal.neighborhood_median_price) flags.push('missing_median: price signal skipped');
  if (!text) flags.push('missing_description: keyword and vacancy signals skipped');
  if (!deal.sqft) flags.push('missing_sqft: repair estimate will use default size');

  return { score, max_score: config.maxScore, tier, priority: tier === 'PRIORITY', breakdown, flags };
}

/** Compact signal codes, e.g. "below_median+2", in breakdown order. */
export function signalCodes(result: DealScore): string[] {
  return result.breakdown.map((line) => `${line.signal}+${line.points}`);
}
