import type { AnalyzedDeal } from '../core/pipeline.js';

export const money = (n: number): string => `$${Math.round(n).toLocaleString('en-US')}`;

function cut(text: string, width: number): string {
  return text.length <= width ? text : `${text.slice(0, width - 1)}…`;
}

/** A fixed-width text table. Numbers right-aligned, text left-aligned. */
export function table(headers: readonly string[], rows: readonly (readonly (string | number)[])[]): string {
  const cells = rows.map((r) => r.map(String));
  const widths = headers.map((h, i) => Math.max(h.length, ...cells.map((r) => (r[i] ?? '').length)));
  const numeric = headers.map((_, i) => rows.length > 0 && rows.every((r) => typeof r[i] === 'number' || /^\$?[\d,.-]+$/.test(String(r[i]))));
  const line = (r: readonly string[]) =>
    r.map((c, i) => (numeric[i] ? c.padStart(widths[i] ?? 0) : c.padEnd(widths[i] ?? 0))).join('  ').trimEnd();
  return [line(headers), widths.map((w) => '-'.repeat(w)).join('  '), ...cells.map(line)].join('\n');
}

export function rankedTable(deals: readonly AnalyzedDeal[]): string {
  return table(
    ['#', 'Address', 'Score', 'Tier', 'ARV', 'MAO', 'Offer', 'Call', 'Top buyer'],
    deals.map((a, i) => {
      const top = a.matching.matches[0];
      return [
        i + 1,
        cut(a.deal.address, 30),
        `${a.scoring.score}/${a.scoring.max_score}`,
        a.scoring.tier,
        money(a.offer.arv),
        money(a.offer.mao),
        money(a.offer.suggested_offer),
        a.offer.recommendation,
        top ? `${top.buyer_id} (${top.fit_score})` : '-',
      ];
    }),
  );
}

export function scoreTable(deals: readonly AnalyzedDeal[]): string {
  return table(
    ['Address', 'Score', 'Tier', 'Signals'],
    deals.map((a) => [cut(a.deal.address, 30), `${a.scoring.score}/${a.scoring.max_score}`, a.scoring.tier, a.scoring.breakdown.map((l) => `${l.signal} +${l.points}`).join(', ') || '-']),
  );
}

export function offerDetail(a: AnalyzedDeal): string {
  const o = a.offer;
  return [
    `${a.deal.address}`,
    `  ARV              ${money(o.arv)} (${o.arv_source}, ${o.arv_confidence} confidence)`,
    `  Repairs          ${money(o.repairs)} (${o.repair_level}${o.repair_terms_matched.length ? `: ${o.repair_terms_matched.join(', ')}` : ''})`,
    `  Assignment fee   ${money(o.assignment_fee)}`,
    `  MAO              ${money(o.mao)}   = ARV × 0.70 − repairs − fee`,
    `  Suggested offer  ${money(o.suggested_offer)}   = MAO × 0.95, rounded down`,
    `  List price       ${money(o.listed_price)}`,
    `  Call             ${o.recommendation}: ${o.recommendation_detail}`,
    ...o.warnings.map((w) => `  ! ${w}`),
  ].join('\n');
}

export function matchDetail(a: AnalyzedDeal): string {
  const m = a.matching;
  const lines = [`${a.deal.address}  (buyer price ${money(m.buyer_price)}, ${m.total_eligible} eligible)`];
  for (const match of m.matches) lines.push(`  ${match.buyer_id}  fit ${match.fit_score}  ${match.name}  [${match.fit.join(', ')}]`);
  for (const r of m.rejected) lines.push(`  x ${r.buyer_id}  ${r.reasons.join('; ')}`);
  return lines.join('\n');
}
