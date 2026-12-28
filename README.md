# re-deal-intelligence

[![ci](https://github.com/Undefinedx77/re-deal-intelligence/actions/workflows/ci.yml/badge.svg)](https://github.com/Undefinedx77/re-deal-intelligence/actions/workflows/ci.yml)
[![license: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

**Find motivated sellers, know your maximum allowable offer, and line up a cash buyer before you make the call.** Every point of the distress score and every dollar of the offer is explained.

## The problem and who it's for

Wholesalers and small investment teams look at hundreds of listings to find a handful of deals. The useful signals are scattered: days on market, price cuts, phrases in the agent remarks ("probate", "sold as-is", "bring all offers"), and the gap to the neighborhood median. Then each candidate needs the same math (ARV, repairs, MAO, an offer that leaves room for an assignment fee) and a check against the buyers' buy boxes.

This tool does those three steps the same way every time, from a CSV or JSON export:

1. **Score** each listing for seller motivation (0–15) and tier it PRIORITY, WATCH or PASS.
2. **Price** it: ARV, repair estimate, MAO and a suggested offer, with every estimated input labeled.
3. **Match** it to cash buyers by ZIP, price, rehab tolerance and bedrooms, with the reason for every rejection.

It's for people who want a repeatable first pass they can audit, not a black box.

## Demo

> _Demo GIF goes here._

```text
$ npm run demo
 #  Address                         Score  Tier           ARV       MAO     Offer  Call       Top buyer
--  ------------------------------  -----  --------  --------  --------  --------  ---------  ---------------
 1  1200 Example Ave, Sampleton, …  14/15  PRIORITY  $620,000  $374,500  $355,500  NEGOTIATE  buyer-001 (99)
 2  14 Synthetic Dr, Demo Springs…  13/15  PRIORITY  $450,000  $272,000  $258,000  WORKABLE   buyer-004 (100)
 3  19 Sample Loop, Demo Springs,…  11/15  PRIORITY  $520,000  $328,000  $311,500  STRONG     buyer-004 (93)
 ...
12 deals: 6 PRIORITY, 2 WATCH, 4 PASS
wrote 12 rows to out/deals.json and out/deals.csv (12 new, 0 updated)
```

All sample data is synthetic: fictional streets, `example.com` domains, and ZIP codes `00101`–`00106`, which aren't real US ZIP codes.

## Architecture

```mermaid
flowchart LR
  subgraph Inputs
    CSV[CSV file] --> DS
    JSON[JSON file] --> DS
    HTTP["POST /deals<br/>HMAC + rate limit"] --> V
  end
  DS[DataSource] --> V[normalizeDeal<br/>zod]
  subgraph core ["src/core (pure, no IO)"]
    V --> S[scoreDeal<br/>0–15 + tier]
    V --> O[calculateOffer<br/>ARV → MAO → offer]
    O --> M[matchBuyers<br/>filters + fit score]
    O --> L[renderOfferLetter<br/>assignment disclosed]
  end
  S --> R[ranked rows]
  M --> R
  R --> SJ[JSON sink]
  R --> SC[CSV sink]
  R --> T[terminal table]
```

The core is pure functions with no file, network or clock access. Adapters do the IO. See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Quickstart

Node 22.13 or newer (Node 22 or 24 LTS). No API keys, no accounts, no `.env` file.

```bash
git clone https://github.com/Undefinedx77/re-deal-intelligence.git
cd re-deal-intelligence
npm install
npm run demo
```

Then try it on your own export:

```bash
npm run rdi -- score my-listings.csv --medians my-medians.json
npm run rdi -- offer my-listings.csv --row 3 --letter --from "Your Name"
npm run rdi -- match my-listings.csv my-buyers.csv --row 3 --top 5
```

Column names follow [`examples/sample-data/deals.sample.csv`](examples/sample-data/deals.sample.csv) and [`buyers.sample.csv`](examples/sample-data/buyers.sample.csv). Numbers can be formatted ("$449,900", "1,420").

## Configuration

The CLI commands `score`, `offer`, `match` and `demo` need no configuration. Only the optional intake server (`rdi serve`) and its client (`rdi send`) read the environment. See [`.env.example`](.env.example).

| Variable | Default | Used by | Meaning |
|---|---|---|---|
| `RDI_WEBHOOK_SECRET` | **none: required** | serve, send | Shared HMAC secret, at least 32 characters. Generate with `openssl rand -hex 32`. The process stops at startup if it is missing or short. |
| `RDI_HOST` | `127.0.0.1` | serve | Interface to listen on |
| `RDI_PORT` | `8787` | serve | Port |
| `RDI_MAX_BODY_BYTES` | `65536` | serve | Larger bodies get `413` |
| `RDI_RATE_LIMIT_PER_MINUTE` | `60` | serve | Sustained requests per client IP |
| `RDI_RATE_LIMIT_BURST` | `10` | serve | Burst allowance per client IP |
| `RDI_SIGNATURE_TOLERANCE_SECONDS` | `300` | serve | Replay window for signed requests |

Scoring, offer and matching rules live in typed config objects (`DEAL_SCORING_CONFIG`, `OFFER_CONFIG`, `MATCH_CONFIG` in `src/core/`). They can be passed to the core functions when used as a library.

## How it works

**Distress score (0–15).** One line per point:

| Signal | Points |
|---|---|
| Days on market: 60+, 120+, 180+ | 1, 2, 3 |
| Price reductions | 1 each, max 3 |
| Keyword groups: motivated, as-is, estate/probate, relocation, condition, cash-only | 1 per group, max 6 |
| Below neighborhood median: any discount, 20% or more | 1, 2 |
| Vacancy language | 1 |

8+ is PRIORITY, 5–7 WATCH, 0–4 PASS. Phrase matching ignores negations, so "Not vacant" and "No TLC needed" score nothing. A negation reaches across at most one word ("never a fixer" is negated; "never been a fixer" is not), and that limit is pinned by a test.

**Offer.**

```text
ARV             = provided ARV → else comps $/sqft × sqft → else neighborhood median (flagged low confidence)
Repairs         = provided estimate → else $15 / $30 / $55 per sqft for light / medium / heavy (from listing language)
MAO             = ARV × 0.70 − repairs − assignment fee ($10,000 default), rounded down to $100
Suggested offer = MAO × 0.95, rounded down to $500, never above MAO
```

The call compares the list price to those numbers: STRONG (at or below the suggested offer), WORKABLE (within MAO), NEGOTIATE (within 15% above MAO), LONG_SHOT, or PASS (the numbers don't work at any price).

**Buyer matching.** Hard filters first (active, ZIP, max price against the buyer's price including the fee, rehab tolerance, minimum beds), each with a stated reason. Then a 0–100 fit score: base 50, price headroom up to +20, track record up to +15, strategy fit +10 (flippers for medium or heavy rehab, landlords for light), and +5 when the buyer names the ZIP.

**Offer letter.** `rdi offer --letter` writes a plain-text letter. Every letter states that the writer is an investor who may close with a partner or assign the contract, and that the closing buyer may pay more. There is no switch to turn that off. See [docs/INDUSTRY-GUIDE.md](docs/INDUSTRY-GUIDE.md).

**Intake server (optional).** `rdi serve` accepts `POST /deals` with an HMAC-SHA256 signature over `timestamp.body`, a 5-minute window and a seen-signature cache against replays. Each client IP gets a token-bucket rate limit (`429` + `Retry-After`) and bodies over the size cap are refused (`413`). Responses carry error codes, never payload values. `rdi send` is the matching client: it signs every attempt fresh and retries `429`/`5xx` with jittered backoff.

## Verification results (synthetic sample data)

These numbers come from this repo's own test run on the synthetic samples, not from production use.

- **199 tests** in 15 files (vitest), all passing on Node 22.
- **Golden parity: 12 of 12 sample deals** match the reference results on every field (score, tier, signals, ARV and source, repair level, repairs, MAO, suggested offer, call, top 3 buyers). The reference file is pinned by SHA-256.
- **Coverage of `src/core`: 100% of lines, 95.2% of branches** (CI fails under 80%).
- HMAC tests cover a tampered body, a tampered timestamp, a replay outside the window, a replay inside it, a future timestamp, a wrong secret and malformed headers.

## Security and privacy

- No secrets in code. The one secret (`RDI_WEBHOOK_SECRET`) is read through a zod-validated config that stops the process if it is missing. There is no fallback value.
- Logs are JSON lines with contact fields, addresses, descriptions and secrets redacted at any depth. Errors carry codes, not values.
- CSV output neutralizes spreadsheet formulas (`=`, `+`, `-`, `@` at the start of a cell). Listing URLs must be `http(s)`.
- Exported rows list buyer IDs and fit scores only, not buyer contact details.
- gitleaks and a sensitive-data scanner run in a pre-commit hook and in CI. See [SECURITY.md](SECURITY.md) and [SECURITY-AUDIT.md](SECURITY-AUDIT.md).
- No scraping. Bring your own data from a source you're allowed to use.

## Roadmap

- MLS / listing-API `DataSource` adapter (the interface is in place; only file adapters ship).
- Notion and Google Sheets sinks (the data model in [`examples/data-model/`](examples/data-model/) imports into both today).
- Real comps: replace the median proxy with sold comps within a radius and date range.
- Contract deadline tracking against the `active_contracts` schema.
- Shared replay cache and rate limiting (for example Redis) for running more than one server instance.

## How this was built

Built with AI assistance: Claude Code wrote the code and Gemini CLI reviewed it. The design decisions are mine, and I verified them. The business rules come from my own deal-analysis design and were ported from a tested JavaScript reference. Golden tests prove the port matches it.

## License and contact

MIT. See [LICENSE](LICENSE).

Questions or project inquiries: see my GitHub profile.
