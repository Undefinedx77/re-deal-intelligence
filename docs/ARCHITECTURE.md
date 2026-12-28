# Architecture

## Layers

```mermaid
flowchart TB
  CLI["src/cli<br/>parseArgs, rendering, exit codes"] --> CORE
  SERVER["src/adapters/http/server.ts<br/>node:http intake"] --> CORE
  CLI --> ADAPTERS
  SERVER --> ADAPTERS
  subgraph CORE ["src/core (pure)"]
    deal["deal.ts<br/>coerce + zod invariants"]
    scoring["scoring.ts"]
    offer["offer.ts"]
    matching["matching.ts"]
    pipeline["pipeline.ts<br/>analyze, rank, flatten"]
    signing["signing.ts<br/>HMAC v1"]
    letter["offer-letter.ts"]
    csv["csv.ts"]
  end
  subgraph ADAPTERS ["src/adapters (IO)"]
    ds["datasource/files.ts<br/>JSON, CSV"]
    sink["sink/files.ts<br/>idempotent JSON, CSV"]
    log["log.ts<br/>redacting JSON logs"]
    retry["retry.ts<br/>full-jitter backoff"]
    rl["http/rate-limit.ts"]
    rc["http/replay-cache.ts"]
    client["http/client.ts"]
  end
  CONFIG["src/config<br/>zod, fail fast"] --> SERVER
  CONFIG --> client
```

**Rule:** nothing in `src/core` touches the file system, the network, environment variables or the clock. Time is passed in (`verifySignature({ now })`, `signPayload(..., timestamp)`), so the core is deterministic and tested without mocks. ESLint and the type checker run over everything. The coverage gate (80% lines and branches) applies to `src/core`.

## Request path (intake server)

```mermaid
sequenceDiagram
  participant C as Client (rdi send)
  participant S as Intake server
  participant K as Core
  C->>C: body = JSON.stringify(deal), ts = now
  C->>S: POST /deals + x-signature-timestamp + x-signature: v1=HMAC(ts.body)
  S->>S: route, method (404 / 405)
  S->>S: token bucket per socket IP (429 + Retry-After)
  S->>S: content-type JSON (415), body ≤ cap (413)
  S->>S: verify HMAC, ±300 s window, constant time (401)
  S->>S: seen-signature cache (409)
  S->>S: JSON.parse (400)
  S->>K: analyzeDeal(payload, buyers)
  K-->>S: errors (400) or scored deal
  S->>S: sink.write([row]) (idempotent by id)
  S-->>C: 200 { id, score, tier, signals, mao, offer, top buyers }
```

Rate limiting happens before the HMAC check, so an unauthenticated flood never costs a signature computation. The client re-signs each retry with a fresh timestamp, so a retry is never mistaken for a replay.

## Data

| Shape | Where | Notes |
|---|---|---|
| Raw deal | any record | Coerced: "$449,900" → 449900. Validated by `DealSchema`. |
| `Deal` | `core/deal.ts` | snake_case fields, the same names as the data model and golden file |
| `DealScore`, `Offer`, `MatchResult` | core | Every point and estimate carries its reason or source |
| `DealRow` | `core/pipeline.ts` | The flat export row. Buyer IDs only, no contact fields. |
| Data model | `examples/data-model/` | `deal_pipeline`, `buyers_list`, `active_contracts` schemas and CSVs that import into Notion, Sheets or Airtable |

Row ids are the first 16 hex characters of SHA-256 over the normalized address and ZIP, so re-importing the same listing updates its row.
