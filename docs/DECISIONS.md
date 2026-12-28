# Decisions

Short architecture decision records. Each one says what was decided, why, and what it costs.

## ADR-001: Scoring is code, not a language model

**Decision.** The distress score, offer math and buyer matching are plain TypeScript functions.
**Why.** In the June 2026 version an AI agent produced the score. When its output parser broke, every deal came back 0/15 and nothing flagged it. A rubric in code costs nothing to run, gives the same answer every time, explains every point and is unit-tested.
**Cost.** The rubric only knows the phrases it lists. Wording it doesn't know scores nothing, and listing language drifts, so the keyword lists need review over time.

## ADR-002: Rubric changes from the June design

1. Distress keywords are grouped (one point per group, up to 6) instead of four single words, and a discount of 20% or more to the neighborhood median earns 2 points. With the June list the maximum was 12, so the documented 15 could never be reached. WATCH (5–7) and PASS (0–4) tiers were added below PRIORITY (8+).
2. Phrase matching ignores negations within one word ("not vacant", "no TLC needed").
3. Offer math runs in the same pass as scoring, for every deal, so the ranked table shows an MAO for each one. In June it was a separate workflow call, and the reference pack moved it into the deal-finder step for PRIORITY deals.
4. Webhook auth moved from a static shared key in a header to HMAC signing (ADR-008).

**Cost.** Scores aren't comparable with June numbers. The golden file (ADR-009) is now the reference.

## ADR-003: The offer letter always discloses assignment

**Decision.** `renderOfferLetter` always includes the assignment disclosure and a "not a contract" paragraph. There is no option to remove them.
**Why.** A growing number of states regulate wholesaling and require written disclosure that the buyer may assign the contract. Not telling a seller is a legal risk and misleading. A tool that makes leaving it out easy is a liability.
**Cost.** Users who want different wording must edit the template in code.

## ADR-004: snake_case field names in the domain model

**Decision.** `Deal`, `Offer` and the export rows keep snake_case (`listed_price`, `suggested_offer`).
**Why.** These are the wire format: scraper payloads, CSV headers, the data-model schemas and the golden results all use them. One naming scheme from input to output means no mapping layer that can drift.
**Cost.** It is unusual in TypeScript, and the linter's naming rules are not enabled.

## ADR-005: Few dependencies

| Dependency | Kind | Why it's here |
|---|---|---|
| `zod` | runtime | Validates config, deals, buyers and the medians file, with readable messages |
| `typescript` 6.0 | dev | Strict type checking. Pinned below 6.1 because `typescript-eslint` supports `<6.1`. |
| `vitest` 5, `@vitest/coverage-v8` 5 | dev | Tests and the coverage gate |
| `eslint` 10, `@eslint/js`, `typescript-eslint` | dev | Lint, including `no-eval` / `no-new-func` |
| `tsx` | dev | Runs the CLI and scripts from source, so `npm run demo` needs no build step |
| `@types/node` 22 | dev | Node 22 API types (the minimum supported runtime) |

**Runtime floor: Node 22.13.** Node 20 reached end-of-life on 2026-04-30, so the minimum is the Node 22 LTS line. It is 22.13 rather than 22.0 because ESLint 10 needs 22.13 and Vitest 5 needs 22.12. CI runs on Node 22 and 24. The runtime code itself uses nothing newer than Node 20 APIs. The floor is about running a supported, patched Node, not about features.

**Not used:** an HTTP framework (`node:http` is enough for two routes and keeps the request path visible), a CSV library (RFC 4180 parse and write is about 90 lines with its own tests, including formula escaping), an HTTP client (Node 20 `fetch`), a CLI framework (`node:util` `parseArgs`), and git-hook managers (plain `.githooks/` plus `core.hooksPath`).

## ADR-006: Copy small helpers instead of a shared package

**Decision.** `shared.ts` (number coercion, phrase matching), `signing.ts` and the sensitive-data scanner are copied from the reference pack into each repo that needs them, with a header naming the origin.
**Why.** Every portfolio repo has to clone, install and run on its own. A shared package would need publishing and versioning, and a reviewer would have to read two repos to understand one.
**Cost.** A fix has to be applied in each copy. Golden-parity tests catch behavior drift in the scoring code.

## ADR-007: In-memory rate limiting and replay cache

**Decision.** The token-bucket limiter and the seen-signature cache live in process memory.
**Why.** The intake server is a small single-process service. In-memory state has no extra infrastructure, and both structures are capped (10,000 client keys, 100,000 signatures) so memory stays bounded.
**Cost.** Both are per process. A restart clears them, so a request captured just before a restart could be replayed once inside its 5-minute window. Several instances don't share state. For more than one instance, move both to a shared store with a TTL. Rate limiting keys on the socket address: behind a proxy, rate-limit at the proxy.

## ADR-008: HMAC-signed webhooks

**Decision.** Senders sign `timestamp + "." + rawBody` with HMAC-SHA256 (`x-signature: v1=<hex>`). The server rejects timestamps more than 300 s away in either direction, compares in constant time, validates the header format strictly, and rejects a signature it has already seen.
**Why.** A static key in a header travels with every request and works forever once leaked. A signature proves knowledge of the secret without sending it, and is useless after the window.
**Cost.** Sender and server clocks must agree within 5 minutes, and the sender must sign the exact bytes it sends.

## ADR-009: Golden parity with the reference pack

**Decision.** `tests/golden/golden.test.ts` checks all 12 sample deals against `expected-results.json` field by field with `toStrictEqual`. The file's SHA-256 is pinned.
**Why.** The logic was ported from a tested JavaScript reference. Exact parity is the proof the port is faithful, and the hash pin stops anyone from "fixing" a failing test by editing the expected data.
**Detail.** The golden file stores the first word of the reference's recommendation text, so "LONG SHOT" is `LONG`. The port uses a proper `LONG_SHOT` code, and the test maps `LONG` to it. The reference file is unchanged.

## ADR-010: Deliberate differences from the reference

- `normalizeBuyer` treats `"No"` / `"no"` as inactive (the data-model CSV uses Yes/No). The reference only recognized `false` / `"false"`.
- `property_url` must be empty or an `http(s)` URL (it is written to CSV and could be rendered).
- `verifySignature` requires the timestamp and current time as arguments. The reference defaulted to the system clock.
- Ties in buyer ranking break by plain string comparison instead of `localeCompare`, so the order doesn't depend on the machine's locale.

None of these changes the golden results.

## ADR-011: TypeScript major updates wait for typescript-eslint

Dependabot ignores TypeScript major versions (`.github/dependabot.yml`): the TypeScript 7 update failed `npm ci` because typescript-eslint 8.77 doesn't support it yet, so a major moves only by hand, once the linter does.

## ADR-012: @types/node follows the lowest supported Node

Dependabot ignores major `@types/node` updates, so the types match Node 22 (the `engines` floor) and code can't use APIs that Node 22 lacks.
