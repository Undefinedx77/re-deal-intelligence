// Small pure helpers: number coercion and negation-aware phrase matching.
// Ported from the reference pack's shared.mjs. Copied into each repo that needs it rather than
// published as a shared package (see docs/DECISIONS.md, ADR-006).

/**
 * Coerce scraped or user-entered values into a finite number.
 * Handles "$350,000", "1,450 sqft", "  87 ", null and undefined. Anything else becomes `fallback`.
 */
export function toNumber(value: unknown, fallback = 0): number {
  if (typeof value === 'number') return Number.isFinite(value) ? value : fallback;
  if (typeof value !== 'string') return fallback;
  const cleaned = value.replace(/[^0-9.-]/g, '');
  if (cleaned === '' || cleaned === '-' || cleaned === '.') return fallback;
  const parsed = Number.parseFloat(cleaned);
  return Number.isFinite(parsed) ? parsed : fallback;
}

/** Trim a value to a string; non-strings become ''. */
export function cleanString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

/**
 * Case-insensitive, word-bounded pattern for a phrase. Spaces and hyphens in the phrase match
 * either spaces or hyphens, so "as-is" also matches "as is".
 */
export function buildTermPattern(term: string): RegExp {
  const escaped = term
    .trim()
    .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    .replace(/[\s-]+/g, '[\\s-]+');
  return new RegExp(`\\b${escaped}\\b`, 'gi');
}

const NEGATION_WINDOW = /\b(no|not|never|without|isn't|is not)\s+(\w+\s+)?$/i;
const LOOKBEHIND_CHARS = 24;

function negatedAt(text: string, index: number): boolean {
  return NEGATION_WINDOW.test(text.slice(Math.max(0, index - LOOKBEHIND_CHARS), index));
}

/**
 * True when `term` appears in `text` at least once without a negation just before it.
 * "not vacant" and "no TLC needed" do not count.
 */
export function hasTerm(text: string, term: string): boolean {
  if (!text) return false;
  const pattern = buildTermPattern(term);
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text)) !== null) {
    if (!negatedAt(text, match.index)) return true;
  }
  return false;
}

/** The terms from `terms` that appear un-negated in `text`, in list order. */
export function findTerms(text: string, terms: readonly string[]): string[] {
  return terms.filter((term) => hasTerm(text, term));
}

/** Round down to the nearest `step`. Offers are always rounded down, never up. */
export function roundDownTo(value: number, step: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.floor(value / step) * step;
}

/** Clamp a number into [min, max]. */
export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
