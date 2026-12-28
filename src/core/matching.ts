// Match a deal to cash buyers by their buy box. Hard filters decide eligibility, a 0–100 fit
// score ranks the eligible buyers, and every rejection carries its reasons.

import { z } from 'zod';
import type { Deal } from './deal.js';
import type { Offer, RepairLevel } from './offer.js';
import { clamp, cleanString, toNumber } from './shared.js';

export interface MatchConfig {
  readonly repairRank: Readonly<Record<RepairLevel, number>>;
  readonly defaultTop: number;
  readonly weights: {
    readonly base: number;
    readonly headroomMax: number;
    readonly trackRecordPerDeal: number;
    readonly trackRecordMax: number;
    readonly strategyFit: number;
    readonly strategyNeutral: number;
    readonly explicitZip: number;
  };
}

export const MATCH_CONFIG: MatchConfig = {
  repairRank: { light: 1, medium: 2, heavy: 3 },
  defaultTop: 5,
  weights: { base: 50, headroomMax: 20, trackRecordPerDeal: 3, trackRecordMax: 15, strategyFit: 10, strategyNeutral: 5, explicitZip: 5 },
};

const REPAIR_LEVELS = ['light', 'medium', 'heavy'] as const;

export const BuyerSchema = z.object({
  id: z.string(),
  name: z.string(),
  email: z.string().nullable(),
  zips: z.array(z.string()),
  max_price: z.number().nonnegative(),
  min_beds: z.number().nonnegative(),
  max_repair_level: z.enum(REPAIR_LEVELS),
  strategies: z.array(z.string()),
  closed_deals: z.number().int().nonnegative(),
  active: z.boolean(),
});

export type Buyer = z.infer<typeof BuyerSchema>;

function list(value: unknown): string[] {
  if (Array.isArray(value)) return value.map((v) => cleanString(String(v))).filter(Boolean);
  const text = typeof value === 'string' || typeof value === 'number' ? String(value) : '';
  return text
    .split(/[,;|]/)
    .map((v) => v.trim())
    .filter(Boolean);
}

/**
 * Coerce a buyer record from any source (CSV, JSON, request body). Unknown rehab levels become "medium".
 * `active` is false for false, "false", "No" and "no" (the data-model CSV uses Yes/No).
 */
export function normalizeBuyer(raw: unknown): Buyer {
  const input = raw !== null && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const id = input['id'];
  const level = input['max_repair_level'];
  const active = input['active'];
  return BuyerSchema.parse({
    id: typeof id === 'string' || typeof id === 'number' ? String(id).trim() : '',
    name: cleanString(input['name']),
    email: cleanString(input['email']) || null,
    zips: list(input['zips']),
    max_price: Math.max(0, toNumber(input['max_price'])),
    min_beds: Math.max(0, toNumber(input['min_beds'])),
    max_repair_level: REPAIR_LEVELS.find((l) => l === level) ?? 'medium',
    strategies: list(input['strategies']).map((s) => s.toLowerCase()),
    closed_deals: Math.max(0, Math.round(toNumber(input['closed_deals']))),
    active: active !== false && active !== 'false' && active !== 'No' && active !== 'no',
  });
}

export interface BuyerMatch {
  readonly buyer_id: string;
  readonly name: string;
  readonly email: string | null;
  readonly fit_score: number;
  readonly fit: readonly string[];
}

export interface BuyerRejection {
  readonly buyer_id: string;
  readonly name: string;
  readonly reasons: readonly string[];
}

export interface MatchResult {
  readonly buyer_price: number;
  readonly matches: readonly BuyerMatch[];
  readonly total_eligible: number;
  readonly rejected: readonly BuyerRejection[];
}

function rejectionReasons(buyer: Buyer, deal: Deal, offer: Offer, config: MatchConfig): string[] {
  const reasons: string[] = [];
  const price = offer.buyer_price;
  if (!buyer.active) reasons.push('inactive');
  if (buyer.zips.length > 0 && !buyer.zips.includes(deal.zip_code)) reasons.push(`does not buy in ${deal.zip_code}`);
  if (buyer.max_price > 0 && price > buyer.max_price) reasons.push(`price ${price} above max ${buyer.max_price}`);
  if (config.repairRank[buyer.max_repair_level] < config.repairRank[offer.repair_level]) {
    reasons.push(`${offer.repair_level} rehab exceeds ${buyer.max_repair_level} tolerance`);
  }
  if (buyer.min_beds > 0 && deal.bedrooms > 0 && deal.bedrooms < buyer.min_beds) {
    reasons.push(`${deal.bedrooms} beds below minimum ${buyer.min_beds}`);
  }
  return reasons;
}

function fitScore(buyer: Buyer, deal: Deal, offer: Offer, config: MatchConfig): { score: number; fit: string[] } {
  const w = config.weights;
  const fit: string[] = [];
  let score = w.base;
  if (buyer.max_price > 0) {
    const headroom = Math.round(clamp(((buyer.max_price - offer.buyer_price) / buyer.max_price) * 100, 0, w.headroomMax));
    score += headroom;
    fit.push(`price headroom +${headroom}`);
  }
  const track = Math.min(w.trackRecordMax, buyer.closed_deals * w.trackRecordPerDeal);
  score += track;
  if (track) fit.push(`${buyer.closed_deals} closed deals +${track}`);

  const wantsFlip = buyer.strategies.includes('flip');
  const wantsRental = buyer.strategies.includes('rental') || buyer.strategies.includes('buy-and-hold');
  if ((offer.repair_level === 'heavy' || offer.repair_level === 'medium') && wantsFlip) {
    score += w.strategyFit;
    fit.push(`flip buyer for ${offer.repair_level} rehab +${w.strategyFit}`);
  } else if (offer.repair_level === 'light' && wantsRental) {
    score += w.strategyFit;
    fit.push(`rental buyer for light rehab +${w.strategyFit}`);
  } else {
    score += w.strategyNeutral;
  }
  if (buyer.zips.includes(deal.zip_code)) {
    score += w.explicitZip;
    fit.push(`targets ${deal.zip_code} +${w.explicitZip}`);
  }
  return { score: Math.min(100, score), fit };
}

/** Rank buyers for one deal. Ties on fit score break by name, so output order is stable. */
export function matchBuyers(
  deal: Deal,
  offer: Offer,
  buyers: readonly unknown[],
  options: { top?: number } = {},
  config: MatchConfig = MATCH_CONFIG,
): MatchResult {
  const top = options.top ?? config.defaultTop;
  const matches: BuyerMatch[] = [];
  const rejected: BuyerRejection[] = [];

  for (const raw of buyers) {
    const buyer = normalizeBuyer(raw);
    const reasons = rejectionReasons(buyer, deal, offer, config);
    if (reasons.length) {
      rejected.push({ buyer_id: buyer.id, name: buyer.name, reasons });
      continue;
    }
    const { score, fit } = fitScore(buyer, deal, offer, config);
    matches.push({ buyer_id: buyer.id, name: buyer.name, email: buyer.email, fit_score: score, fit });
  }

  matches.sort((a, b) => b.fit_score - a.fit_score || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  return { buyer_price: offer.buyer_price, matches: matches.slice(0, top), total_eligible: matches.length, rejected };
}
