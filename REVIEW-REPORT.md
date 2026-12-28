# Review Report: re-deal-intelligence

Phase 5 (verification gate), 2026-12-27, Node v22.24.0.

**Gate status: NOT PASSED.** Every automated check passes. The independent model review could not run (see "Independent review"), so the gate stays open until that is resolved.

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

## Independent review

The v2 process calls for an independent review with Gemini CLI. It did not run:

- **Gemini CLI 0.45.2** failed at sign-in. Google reported that the free "Gemini Code Assist for individuals" tier no longer supports this client. The failure happened before the prompt was sent, so no repository content went to the service.
- **Safety note for the next attempt:** in an untrusted folder, Gemini CLI silently overrides `--approval-mode plan` (read-only) to `default`. Any rerun should happen in a disposable clone, as this attempt did. That clone showed 0 changed files afterwards.

No other model was substituted. The repository owner decides how the independent review is done.

## Builder self-review (not independent)

While the gate ran, the builder (Claude Code) reviewed the server and sink code again. It found two problems and fixed both with tests. These do not replace the independent review.

| ID | Finding | Fix | Test |
|---|---|---|---|
| R-01 | **Lost or failed writes under concurrency.** The intake server writes to its sink once per request. The JSON and CSV file sinks read the file, merge and replace it. Two overlapping writes collided on the temp file (`ENOENT` on rename) and could drop an update. Reproduced with 25 concurrent writes before the fix. | Writes are queued per sink, so one read-merge-write runs at a time, and a failed write doesn't block the queue. Two separate processes writing the same file are still not coordinated; this is documented in the code. | `tests/adapters/files.test.ts`: "concurrent writes to one sink lose no rows", "a failed write does not block the writes queued after it" |
| R-02 | **Slow clients could hold connections.** The server used Node's defaults (5-minute request timeout). | `requestTimeout` 15 s and `headersTimeout` 10 s. | `tests/adapters/http.test.ts`: "cuts off slow clients long before the Node default" |

## Open items before push

1. Run the independent review (or decide on a replacement), and fix every valid finding.
2. If no independent review runs, change the README's "How this was built" line before any push.
3. After the gate passes: tag `v0.1.0`.
