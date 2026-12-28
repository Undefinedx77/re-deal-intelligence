// Maximum allowable offer (MAO) math for wholesale deals.
//   MAO             = ARV × 0.70 − estimated repairs − assignment fee   (rounded down to $100)
//   Suggested offer = MAO × 0.95                                         (rounded down to $500)
//   Never offer above MAO.
// Every estimated input is labeled, so nobody mistakes a proxy for a comp.

import type { Deal } from './deal.js';
import { findTerms, roundDownTo } from './shared.js';

export type RepairLevel = 'light' | 'medium' | 'heavy';
export type ArvSource = 'provided' | 'comps' | 'neighborhood_median' | 'none';
export type Confidence = 'high' | 'medium' | 'low';
export type Recommendation = 'STRONG' | 'WORKABLE' | 'NEGOTIATE' | 'LONG_SHOT' | 'PASS';

export interface OfferConfig {
  readonly arvMultiplier: number;
  readonly offerDiscount: number;
  readonly defaultAssignmentFee: number;
  readonly defaultSqft: number;
  readonly repairPerSqft: Readonly<Record<RepairLevel, number>>;
  readonly repairTerms: { readonly heavy: readonly string[]; readonly medium: readonly string[] };
  readonly roundMaoTo: number;
  readonly roundOffersTo: number;
  readonly negotiateBand: number;
}

export const OFFER_CONFIG: OfferConfig = {
  arvMultiplier: 0.7,
  offerDiscount: 0.95,
  defaultAssignmentFee: 10000,
  defaultSqft: 1500,
  repairPerSqft: { light: 15, medium: 30, heavy: 55 },
  repairTerms: {
    heavy: ['fire damage', 'foundation issues', 'foundation repair', 'gut', 'tear down', 'teardown', 'mold', 'roof needs replacement', 'major repairs', 'water damage', 'structural issues', 'structural damage'],
    medium: ['fixer', 'fixer upper', 'tlc', 'needs work', 'handyman', 'dated', 'original condition', 'investor special', 'contractor special'],
  },
  roundMaoTo: 100,
  roundOffersTo: 500,
  negotiateBand: 0.15,
};

export const RECOMMENDATION_TEXT: Readonly<Record<Recommendation, string>> = {
  STRONG: 'list price is at or below the suggested offer',
  WORKABLE: 'list price is within MAO',
  NEGOTIATE: 'list price is within 15% of MAO',
  LONG_SHOT: 'list price is far above MAO; offer only if the seller is highly motivated',
  PASS: 'the numbers do not work at any price',
};

export interface ArvEstimate {
  readonly arv: number;
  readonly source: ArvSource;
  readonly confidence: Confidence;
}

/** After-repair value, in order of preference: provided ARV → comps × sqft → neighborhood median. */
export function estimateArv(deal: Deal): ArvEstimate {
  if (deal.arv > 0) return { arv: deal.arv, source: 'provided', confidence: 'high' };
  if (deal.comp_price_per_sqft > 0 && deal.sqft > 0) {
    return { arv: Math.round(deal.comp_price_per_sqft * deal.sqft), source: 'comps', confidence: 'medium' };
  }
  if (deal.neighborhood_median_price > 0) {
    return { arv: deal.neighborhood_median_price, source: 'neighborhood_median', confidence: 'low' };
  }
  return { arv: 0, source: 'none', confidence: 'low' };
}

/** Repair scope from listing language. Heavy terms win over medium ones; negated terms are ignored. */
export function estimateRepairLevel(description: string, config: OfferConfig = OFFER_CONFIG): { level: RepairLevel; matched: string[] } {
  const heavy = findTerms(description, config.repairTerms.heavy);
  if (heavy.length) return { level: 'heavy', matched: heavy };
  const medium = findTerms(description, config.repairTerms.medium);
  if (medium.length) return { level: 'medium', matched: medium };
  return { level: 'light', matched: [] };
}

export interface Offer {
  readonly arv: number;
  readonly arv_source: ArvSource;
  readonly arv_confidence: Confidence;
  readonly repair_level: RepairLevel;
  readonly repair_terms_matched: readonly string[];
  readonly repairs: number;
  readonly assignment_fee: number;
  readonly mao: number;
  readonly suggested_offer: number;
  /** What an end buyer pays: suggested offer plus assignment fee. */
  readonly buyer_price: number;
  readonly listed_price: number;
  readonly gap_to_list: number;
  readonly viable: boolean;
  readonly recommendation: Recommendation;
  readonly recommendation_detail: string;
  readonly warnings: readonly string[];
}

function recommend(deal: Deal, mao: number, suggestedOffer: number, viable: boolean, config: OfferConfig): Recommendation {
  if (!viable) return 'PASS';
  const list = deal.listed_price;
  if (list > 0 && list <= suggestedOffer) return 'STRONG';
  if (list > 0 && list <= mao) return 'WORKABLE';
  if (list > 0 && (list - mao) / list <= config.negotiateBand) return 'NEGOTIATE';
  return 'LONG_SHOT';
}

/** Full offer calculation for a validated deal. */
export function calculateOffer(deal: Deal, config: OfferConfig = OFFER_CONFIG): Offer {
  const arvEstimate = estimateArv(deal);
  const repair = estimateRepairLevel(deal.listing_description, config);
  const sqftUsed = deal.sqft > 0 ? deal.sqft : config.defaultSqft;
  const repairs = deal.repair_estimate > 0 ? deal.repair_estimate : config.repairPerSqft[repair.level] * sqftUsed;
  const assignmentFee = deal.assignment_fee > 0 ? deal.assignment_fee : config.defaultAssignmentFee;

  const rawMao = arvEstimate.arv * config.arvMultiplier - repairs - assignmentFee;
  const mao = Math.max(0, roundDownTo(rawMao, config.roundMaoTo));
  const suggestedOffer = Math.min(mao, roundDownTo(mao * config.offerDiscount, config.roundOffersTo));
  const viable = rawMao > 0 && arvEstimate.arv > 0;
  const recommendation = recommend(deal, mao, suggestedOffer, viable, config);

  const warnings: string[] = [];
  if (arvEstimate.confidence === 'low') warnings.push('ARV is a neighborhood-median proxy: pull real comps before making any offer');
  if (deal.repair_estimate <= 0) warnings.push(`repairs estimated from listing language (${repair.level}): confirm with a walkthrough`);
  if (deal.sqft <= 0) warnings.push(`sqft missing: repairs assume ${config.defaultSqft} sqft`);

  return {
    arv: arvEstimate.arv,
    arv_source: arvEstimate.source,
    arv_confidence: arvEstimate.confidence,
    repair_level: repair.level,
    repair_terms_matched: repair.matched,
    repairs,
    assignment_fee: assignmentFee,
    mao,
    suggested_offer: suggestedOffer,
    buyer_price: suggestedOffer + assignmentFee,
    listed_price: deal.listed_price,
    gap_to_list: deal.listed_price - suggestedOffer,
    viable,
    recommendation,
    recommendation_detail: RECOMMENDATION_TEXT[recommendation],
    warnings,
  };
}
