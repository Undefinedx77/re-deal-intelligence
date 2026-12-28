# Security policy

## Reporting a vulnerability

Please report it privately through GitHub: on this repository's **Security** tab, choose **Report a vulnerability**. Don't open a public issue for a security problem.

I aim to acknowledge reports within 7 days.

## Supported versions

Only the latest release on `main` receives fixes.

## What's in scope

- The HMAC verification, replay cache and rate limiter in `rdi serve`
- Input validation of deals, buyers and config
- Output handling (CSV formula escaping, log redaction)
- The sensitive-data scanner and its CI and pre-commit use

## Design notes

- The only secret is `RDI_WEBHOOK_SECRET`. It is read from the environment, validated at startup (at least 32 characters), never logged and never echoed in errors. There is no default.
- The replay cache and rate limiter are in-memory and per process (`docs/DECISIONS.md`, ADR-007).
- The server binds to `127.0.0.1` by default. Put it behind TLS (a reverse proxy) before exposing it to a network.
- All data in `examples/` is synthetic.
