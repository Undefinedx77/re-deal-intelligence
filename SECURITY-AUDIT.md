# Security Audit: re-deal-intelligence

Phase 3 (sanitize) audit, 2026-12-27, updated after the Phase 4 build the same day. Every finding, its fix and its status. The gate for Phase 5 is zero open findings. **Open findings: 0.**

## Scope

What was copied in, and from where:

| Destination | Source | Notes |
|---|---|---|
| `examples/sample-data/deals.sample.json`, `buyers.sample.json`, `market-medians.sample.json` | reference pack `sample-data/` | Unchanged copies |
| `examples/sample-data/expected-results.json` | reference pack `sample-data/` | Byte-identical (SHA-256 `e241b7d2…7d93df1b`, pinned by the golden test in Phase 4). It also holds the leads and briefs slices, which this repo doesn't use; they stay so the file matches the reference byte for byte. |
| `examples/sample-data/invalid-payloads.json` | reference pack `sample-data/` | Reduced to the `deals` cases |
| `examples/data-model/schemas.json` | reference pack `data-model/` | Reduced to `deal_pipeline`, `buyers_list`, `active_contracts` |
| `examples/data-model/csv/{deal-pipeline,buyers-list,active-contracts}.csv` | reference pack `data-model/csv/` | Unchanged copies |
| `scripts/scan-sensitive.ts` | reference pack `scripts/scan-sensitive.mjs` | Phase 4: TypeScript port with the F-03, F-04 and F-12 changes; the `.mjs` copy was removed |
| `.port-source/` (gitignored, never committed) | reference pack `reference-logic/` and `tests/` | The JavaScript that was ported to TypeScript. Deleted in Phase 4 once the port and its tests passed. |
| `examples/sample-data/deals.sample.csv`, `buyers.sample.csv` | generated from the JSON samples by `scripts/make-sample-csv.ts` | Phase 4. A test proves CSV and JSON input give identical results. |

Deliberately **not** included: any scraping code (no listing-site scrapers, browser automation, stealth plugins or user-agent rotation), any file from the private source project (nothing was copied from it; the payload field names already exist in the synthetic samples), real addresses or ZIP codes, outreach prompts, and the lead-scoring and caption logic owned by other repos.

## Checks run

| Check | Tool | Result |
|---|---|---|
| Secrets, whole tree including `.port-source/` | gitleaks 8.30.1 `dir --redact` | No leaks found |
| Sensitive-data rules + private denylist | `scripts/scan-sensitive.mjs` with the denylist passed through `SCAN_DENYLIST` at run time | 0 findings (16 rules, full denylist loaded) |
| Key prefixes `sk-` `secret_` `ntn_` `ghp_` `gho_` `ghs_` `github_pat_` `xox?-` `AKIA` `AIza` `eyJ`, `Bearer ` | `/usr/bin/grep -E` | 2 hits, both the scanner's own detection rules (not secrets) |
| `*.app.n8n.cloud` hosts | grep | 0 |
| UUIDs | grep | 0 |
| 32+ character hex | grep | 1 hit: the test-only HMAC secret (F-02) |
| 16-character mixed IDs (n8n style) | grep | 7 hits, all code identifiers (`toleranceSeconds`, `buildTermPattern`) |
| Google Drive / Docs IDs and URLs | grep | 0 |
| Email addresses | grep | 12 hits: 6 synthetic buyer addresses on reserved `example.com/.org/.net` domains, each in two files (F-01) |
| Phone numbers (separated and 10-digit runs) | grep | 0 real numbers (the only digit run is inside the F-02 test secret) |
| `/Users/<name>` and `/home/<name>` paths | grep | 0 |
| This machine's hostname (three forms) and local username | grep, values held in shell variables and never printed | 0 |
| Real CA ZIP codes (`9xxxx`) | grep | 0 (samples use `00101`–`00106`, which aren't real ZIPs) |
| Scraping and nondisclosure wording | grep | 0 |
| Images, GIFs, PDFs needing EXIF/GPS/author stripping | `find` | None in the repo |

**Canary check (2026-12-27).** Before these results count as clean, each tool had to catch a planted fake secret. A randomly generated fake GitHub token went into a scratch copy of the repo outside the repo itself. gitleaks, the scanner (with the denylist) and `/usr/bin/grep` all caught it, and the copy was then deleted. Re-run on the real repo: gitleaks found no leaks, the scanner found 0 in 23 files, and grep found 0 tokens.

## Findings

| ID | Severity | Finding | Fix | Status |
|---|---|---|---|---|
| F-01 | Policy | The synthetic buyer fixtures (`buyers.sample.json`, `buyers-list.csv`) hold 6 email addresses on reserved `example.*` domains. | Owner decision (2026-12-27): the no-email rule covers real addresses only. Reserved `example.com/.org/.net` addresses in synthetic data are allowed, and the scanner's email rule already permits exactly these domains. The field stays. | Resolved (accepted) |
| F-02 | Low | The reference signing test uses a hard-coded hex string as its HMAC secret and needs a `scan:allow` marker. | `tests/helpers.ts` builds `TEST_SECRET` at run time from a short prefix padded with `x`. No secret-shaped literal is committed. `.port-source/` was deleted once the port landed. | Fixed (Phase 4) |
| F-03 | Medium | The scanner's phone rule needs a separator before the last four digits, so a bare 10-digit run, or an area code in parentheses followed directly by seven digits, goes undetected (confirmed with a probe file outside the repo). gitleaks doesn't look for phone numbers. | `scripts/scan-sensitive.ts` (repo copy only; the reference pack is unchanged) matches optional `+1`, optional parentheses and optional separators, and is not fooled by longer digit runs. The `555-0100`–`555-0199` exemption works in every format. Tests: `tests/unit/scan-sensitive.test.ts`, "phone rule (F-03)" (6 real formats flagged, 3 fictional allowed). | Fixed (Phase 4) |
| F-04 | Low | The scanner only reads a fixed list of extensions and skips `.tsx`, `.sh`, `.svg`, `.toml`, `.xml`. | Extensions added (`.tsx .jsx .mts .cts .sh .svg .toml .xml .ini .cfg .css`). The test plants a token in a file of each type and expects exactly one finding. | Fixed (Phase 4) |
| F-05 | Medium | The signature check rejects old timestamps but accepts an identical signed request again within the 300 s window, so a captured request can be replayed for up to 5 minutes. | `src/adapters/http/replay-cache.ts`: a seen-signature cache that expires after twice the window and is capped at 100,000 entries. A duplicate gets `409 replayed_request`. **It is in-memory and per process**: a restart clears it, and separate instances don't share it (README, SECURITY.md, ADR-007). Sinks also write idempotently by a hash of address + ZIP, and the client re-signs every retry. Tests: `tests/adapters/http.test.ts` "409 when the same signed request is replayed inside the window", plus cache expiry and size-cap tests. | Fixed (Phase 4) |
| F-06 | Low | `verifySignature` decodes the signature with `Buffer.from(hex)`, which silently drops non-hex characters. The length check and constant-time compare stop this from being exploitable, but malformed input isn't rejected outright. | The header must match `^v1=[0-9a-f]{64}$` before decoding, and the timestamp must be 1–12 digits. Tests: six malformed-signature cases (including non-hex, uppercase and the wrong version) and six malformed-timestamp cases. | Fixed (Phase 4) |
| F-07 | Medium | `property_url` is any string, and it is written to CSV files and the offer letter. A value starting with `=`, `+`, `-` or `@` becomes a formula when the CSV opens in a spreadsheet, and a `javascript:` URL could end up in rendered output. | `DealSchema` requires an empty value or an `http(s)` URL. `toCsv` prefixes text cells starting with `= + - @`, tab or CR with an apostrophe, in every column (numbers are untouched), and the CSV sink strips it on re-read so it isn't doubled. Tests: 4 rejected URLs, 6 formula prefixes, a negative-number case and a sink round trip. | Fixed (Phase 4) |
| F-08 | Low | `listing_description` has no length limit (by design, it is never truncated), and the HTTP intake would accept any body size. | The intake caps the body at `RDI_MAX_BODY_BYTES` (default 64 KB, max 1 MB) by `Content-Length` and while streaming, and answers `413`. File inputs are capped at 10 MB. The CLI keeps full descriptions. Tests: 413 by header and by chunked stream. | Fixed (Phase 4) |
| F-09 | Low | Buyer names and contact fields pass through match results, so they could reach logs. | The logger redacts keys matching name, email, phone, address, description, secret, token, key, signature or password at any depth. Export rows (`DealRow`) carry buyer IDs and fit scores only. Server responses return buyer IDs only. Tests: redaction and "no buyer contact details" in rows. | Fixed (Phase 4) |
| F-10 | Process | In this build environment `grep` is a wrapper that returned zero hits for every pattern, including ones that must match. | All greps re-run with `/usr/bin/grep`; results above are from the re-run. Scripts call the scanner, not shell grep. | Fixed |
| F-11 | Low | The pinned commit SHAs of the GitHub Actions and the gitleaks release checksum in `ci.yml` trip the long-hex rule. | Each line carries a `scan:allow` marker with the reason (public pins, not secrets). The pinned golden-file SHA-256 in `tests/golden/golden.test.ts` is marked the same way. | Fixed |
| F-12 | Low | After `npm install`, 21 `sha512-…` integrity hashes in `package-lock.json` tripped the n8n-style-ID rule (base64 fragments). | The scanner exempts only lines that are exactly a lockfile `"integrity": "sha256/384/512-…"` entry, and the denylist still applies to them. The rest of the lockfile is scanned as usual, and gitleaks scans all of it. Test: "exempts lockfile integrity hashes from the ID rules but not from the denylist". | Fixed (Phase 4) |

## Leak prevention in place

- `.gitignore` covers `.env*` (keeps `.env.example`), `.scan-denylist`, `data/`, `out/`, `logs/`, `*.log`, `node_modules/`, `coverage/`, `dist/`, `.DS_Store`, `.aegis/`, `*.gguf` and `.port-source/`. Each rule was checked with `git check-ignore`.
- `.githooks/pre-commit` runs `gitleaks git --pre-commit --staged --redact` and then the scanner, and blocks the commit on any finding. Tested: a staged file with a randomly generated fake GitHub token was blocked (exit 1), then removed. The clean tree passes. Private terms reach the hook only through `SCAN_DENYLIST` or `SCAN_DENYLIST_FILE` (a path outside the repo).
- `.github/workflows/ci.yml`: a `test` job (typecheck, lint, tests with the 80% `src/core` coverage gate, the demo on a clean checkout with no `.env`, the scanner) and a `secrets` job (gitleaks 8.30.1 from the release tarball, SHA-256 checked, full history). Actions are pinned by commit SHA, and permissions are read-only. Dependabot covers npm and Actions.
- `git config user.email` is a `users.noreply.github.com` address, checked before the first commit.

## Data statement

Every record in `examples/` is synthetic: fictional street names, `listings.example.com` URLs, ZIP codes `00101`–`00106` (not real US ZIPs), and LLC names built from words like Sample, Example, Placeholder, Demo, Fictional and Mock. The reference pack these come from was rebuilt from design documents. It holds no exported or production data, and none of its numbers are production results.
