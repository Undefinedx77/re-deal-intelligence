# Changelog

All notable changes are listed here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses [Semantic Versioning](https://semver.org/).

## [0.1.0] - 2026-12-27

### Added

- Distress scoring (0–15) with PRIORITY / WATCH / PASS tiers and a per-point breakdown.
- Offer calculator: ARV with labeled source, repair estimate, MAO, suggested offer and a STRONG / WORKABLE / NEGOTIATE / LONG_SHOT / PASS call.
- Buyer matching with hard filters, rejection reasons and a 0–100 fit score.
- Offer-letter template that always discloses possible assignment.
- CLI: `score`, `offer`, `match`, `demo`, `serve`, `send`.
- JSON and CSV data sources, and idempotent JSON and CSV sinks with formula escaping.
- Optional intake server: HMAC-SHA256 verification, replay cache, per-IP rate limiting, body size cap.
- Signed client with full-jitter retries.
- Golden-parity tests against the reference results for all 12 sample deals.
- gitleaks and sensitive-data scanning in a pre-commit hook and in CI.

### Requirements

- Node 22.13 or newer. CI tests Node 22 and 24.
