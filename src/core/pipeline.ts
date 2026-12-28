// One pass over a deal: validate → score → offer → match. Pure: callers do the IO.

import { createHash } from 'node:crypto';
import { normalizeDeal, withMedian, type Deal, type MarketMedians } from './deal.js';
import { matchBuyers, type MatchResult } from './matching.js';
import { calculateOffer, type Offer } from './offer.js';
import { scoreDeal, signalCodes, type DealScore } from './scoring.js';

export interface AnalyzedDeal {
  /** Stable id: SHA-256 of the normalized address and ZIP. Re-importing a deal maps to the same id. */
  readonly id: string;
  readonly deal: Deal;
  readonly scoring: DealScore;
  readonly offer: Offer;
  readonly matching: MatchResult;
}

export type AnalyzeResult = { ok: true; value: AnalyzedDeal } | { ok: false; errors: readonly string[] };

export interface AnalyzeOptions {
  readonly medians?: MarketMedians;
  readonly top?: number;
}

export function dealId(deal: Pick<Deal, 'address' | 'zip_code'>): string {
  const key = `${deal.address.toLowerCase().replace(/\s+/g, ' ').trim()}|${deal.zip_code}`;
  return createHash('sha256').update(key).digest('hex').slice(0, 16);
}

export function analyzeDeal(raw: unknown, buyers: readonly unknown[], options: AnalyzeOptions = {}): AnalyzeResult {
  const input = options.medians ? withMedian(raw, options.medians) : raw;
  const normalized = normalizeDeal(input);
  if (!normalized.ok) return { ok: false, errors: normalized.errors };
  const { deal } = normalized;
  const scoring = scoreDeal(deal);
  const offer = calculateOffer(deal);
  const matching = matchBuyers(deal, offer, buyers, options.top === undefined ? {} : { top: options.top });
  return { ok: true, value: { id: dealId(deal), deal, scoring, offer, matching } };
}

/** Highest score first; ties go to the larger discount between list price and suggested offer, then address. */
export function rankDeals(deals: readonly AnalyzedDeal[]): AnalyzedDeal[] {
  return [...deals].sort(
    (a, b) =>
      b.scoring.score - a.scoring.score ||
      a.offer.gap_to_list - b.offer.gap_to_list ||
      (a.deal.address < b.deal.address ? -1 : a.deal.address > b.deal.address ? 1 : 0),
  );
}

export interface DealRow {
  readonly id: string;
  readonly address: string;
  readonly zip_code: string;
  readonly listed_price: number;
  readonly days_on_market: number;
  readonly price_reductions: number;
  readonly score: number;
  readonly tier: string;
  readonly signals: string;
  readonly arv: number;
  readonly arv_source: string;
  readonly repair_level: string;
  readonly repairs: number;
  readonly assignment_fee: number;
  readonly mao: number;
  readonly suggested_offer: number;
  readonly recommendation: string;
  /** Buyer ids with fit scores only; contact details stay out of exported rows. */
  readonly top_buyers: string;
  readonly property_url: string;
  readonly source: string;
}

export const DEAL_ROW_COLUMNS: readonly (keyof DealRow)[] = [
  'id', 'address', 'zip_code', 'listed_price', 'days_on_market', 'price_reductions', 'score', 'tier', 'signals',
  'arv', 'arv_source', 'repair_level', 'repairs', 'assignment_fee', 'mao', 'suggested_offer', 'recommendation',
  'top_buyers', 'property_url', 'source',
];

/** Flatten an analyzed deal into one exportable row. */
export function toDealRow(a: AnalyzedDeal): DealRow {
  return {
    id: a.id,
    address: a.deal.address,
    zip_code: a.deal.zip_code,
    listed_price: a.deal.listed_price,
    days_on_market: a.deal.days_on_market,
    price_reductions: a.deal.price_reductions,
    score: a.scoring.score,
    tier: a.scoring.tier,
    signals: signalCodes(a.scoring).join('; '),
    arv: a.offer.arv,
    arv_source: a.offer.arv_source,
    repair_level: a.offer.repair_level,
    repairs: a.offer.repairs,
    assignment_fee: a.offer.assignment_fee,
    mao: a.offer.mao,
    suggested_offer: a.offer.suggested_offer,
    recommendation: a.offer.recommendation,
    top_buyers: a.matching.matches.map((m) => `${m.buyer_id} (${m.fit_score})`).join('; '),
    property_url: a.deal.property_url,
    source: a.deal.source,
  };
}
