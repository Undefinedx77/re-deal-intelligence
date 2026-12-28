# Contributing

1. `npm install` (also points git at `.githooks/`, so the pre-commit hook runs gitleaks and the sensitive-data scanner).
   Install [gitleaks](https://github.com/gitleaks/gitleaks) 8.x, or set `GITLEAKS_BIN` to its path.
2. Make the change with a test. Prefer hand-computed expected values over snapshots: write the arithmetic in a comment, as in `tests/unit/offer.test.ts`.
3. `npm run verify` runs typecheck, lint, tests with the coverage gate, and the scan.
4. Use conventional commits (`feat:`, `fix:`, `test:`, `docs:`, `chore:`).

**Changing the rubric or the offer math:** golden parity (`tests/golden/`) will fail, by design. Explain the change in an ADR in `docs/DECISIONS.md`, and update the golden file and its pinned hash in the same commit as the code change.

**Sample data must stay synthetic:** fictional names, `example.com` / `.org` / `.net` emails, `555-01xx` phone numbers, and ZIP codes `00101`–`00106`.

**Private terms for the scanner** (your name, city, old IDs) go in `SCAN_DENYLIST` or in a `.scan-denylist` file, which is gitignored. Never in a commit.
