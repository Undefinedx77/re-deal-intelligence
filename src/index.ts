// Public API: the pure core. Adapters (files, HTTP) are imported from their own modules.
export { normalizeDeal, withMedian, DealSchema, type Deal, type MarketMedians, type NormalizeResult } from './core/deal.js';
export { scoreDeal, signalCodes, DEAL_SCORING_CONFIG, type DealScore, type ScoreLine, type Tier, type DealScoringConfig } from './core/scoring.js';
export {
  calculateOffer, estimateArv, estimateRepairLevel, OFFER_CONFIG, RECOMMENDATION_TEXT,
  type Offer, type OfferConfig, type Recommendation, type RepairLevel, type ArvSource,
} from './core/offer.js';
export { matchBuyers, normalizeBuyer, MATCH_CONFIG, BuyerSchema, type Buyer, type BuyerMatch, type MatchResult } from './core/matching.js';
export { signPayload, verifySignature, SIGNATURE_HEADER, TIMESTAMP_HEADER, type VerifyResult } from './core/signing.js';
export { analyzeDeal, rankDeals, toDealRow, dealId, DEAL_ROW_COLUMNS, type AnalyzedDeal, type DealRow } from './core/pipeline.js';
export { renderOfferLetter, ASSIGNMENT_DISCLOSURE, type LetterParties } from './core/offer-letter.js';
export { parseCsv, parseCsvRecords, toCsv } from './core/csv.js';
