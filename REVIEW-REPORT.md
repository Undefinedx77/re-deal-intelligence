# Review Report: re-deal-intelligence

## Status

| Review | Status |
|---|---|
| Self-review during the build (Claude Code) | Done, below |
| Independent review | Separate Claude session on commit `a0384c4`, 2026-12-27. Findings: 0. |
| Owner review (Joey Al) | Not yet recorded |
| Gemini review | Not done: the CLI's free sign-in no longer supports this client. Not claimed anywhere |

The README's "How this was built" line is: "Built with Claude Code. Independently reviewed in a separate Claude session. Details in REVIEW-REPORT.md." The owner review is added to it, and to this table, once Joey Al confirms he has read the README on GitHub.

The first Phase 5 run (below) was recorded on 2026-12-27 at `ee9c7c2`, when the Gemini review was still the plan. The fix pass after it is recorded under "Fix pass".

## Checks

| Check | Result |
|---|---|
| Canary first (a randomly generated fake token committed in a scratch clone) | Caught by gitleaks `git` (history), gitleaks `dir`, the scanner and `/usr/bin/grep`. The clone was then deleted. |
| gitleaks, full history | 0 leaks (11 commits at the time of the scan; every later commit also passed the pre-commit hook) |
| Sensitive-data scanner with the private denylist | 0 findings in 74 files |
| Hostname (three forms) and local username in tracked files | 0 |
| Fresh clone (session scratchpad), `npm ci`, no `.env`, no denylist file | Typecheck clean, lint clean, tests green, `npm run demo` green. The demo also ran green with an empty environment (`PATH` and `HOME` only). |
| Tests | 199 passed in 15 files, three consecutive full runs with no flakes |
| Golden parity | 12 of 12 sample deals match on every field. The expected-results file is pinned by SHA-256. |
| Coverage of `src/core` | 100% lines, 95.2% branches (gate: 80%) |
| Commit identity | Every author and committer address is `users.noreply.github.com` |

## Gemini review (blocked)

The v2 process first called for an independent review with Gemini CLI. It did not run:

- **Gemini CLI 0.45.2** failed at sign-in. Google reported that the free "Gemini Code Assist for individuals" tier no longer supports this client. The failure happened before the prompt was sent, so no repository content went to the service.
- **Safety note for the next attempt:** in an untrusted folder, Gemini CLI silently overrides `--approval-mode plan` (read-only) to `default`. Any rerun should happen in a disposable clone, as this attempt did. That clone showed 0 changed files afterwards.

No other model was substituted. The owner then chose a separate Claude session as the independent reviewer (see Status).

## Builder self-review (not independent)

While the gate ran, the builder (Claude Code) reviewed the server and sink code again. It found two problems and fixed both with tests. These do not replace the independent review.

| ID | Finding | Fix | Test |
|---|---|---|---|
| R-01 | **Lost or failed writes under concurrency.** The intake server writes to its sink once per request. The JSON and CSV file sinks read the file, merge and replace it. Two overlapping writes collided on the temp file (`ENOENT` on rename) and could drop an update. Reproduced with 25 concurrent writes before the fix. | Writes are queued per sink, so one read-merge-write runs at a time, and a failed write doesn't block the queue. Two separate processes writing the same file are still not coordinated; this is documented in the code. | `tests/adapters/files.test.ts`: "concurrent writes to one sink lose no rows", "a failed write does not block the writes queued after it" |
| R-02 | **Slow clients could hold connections.** The server used Node's defaults (5-minute request timeout). | `requestTimeout` 15 s and `headersTimeout` 10 s. | `tests/adapters/http.test.ts`: "cuts off slow clients long before the Node default" |
| R-03 | **`--row N` skipped over invalid rows** in `offer` and `match`. After "row 2 skipped", `--row 3` picked the fourth row of the file, or failed as out of range. The same bug was fixed in b2b-lead-scoring-engine (its R-02). | `--row` now indexes file rows; picking an invalid row is a usage error that says so. `send` already indexed file rows. | `tests/cli/cli.test.ts`: "--row counts file rows, so it agrees with the "row N skipped" messages" |

## Open items

- The owner review (Joey Al), not yet recorded.
- `v0.1.0` is tagged only when the repo goes public.

## Fix pass (2026-12-27)

One pass of fixes before the owner's review, pushed as one push.

- R-03 (above): `--row` fixed, with a test.
- README: test count 199 → 200; the "How this was built" line now matches the reviews actually planned (see Status).
- Dependabot: the `actions/checkout` and `actions/setup-node` updates were merged after CI passed on each; the TypeScript 7 group PR was closed, and TypeScript major updates are now ignored in `.github/dependabot.yml` (see `docs/DECISIONS.md`).
- Gate re-run in a fresh clone at `80d7fef`: canary caught by all three tools, gitleaks on full history clean, scanner with the private denylist 0 findings, 200 tests passed, two repeat runs green, demo green with a normal and an empty environment.

## Independent review findings

None for this repository in the separate Claude session's review of commit `a0384c4` (2026-12-27).
