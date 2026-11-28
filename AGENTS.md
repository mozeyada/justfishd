# AGENTS.md — JustFishd build rules (self-contained)

Read this file first, then `docs/BUILD-LOG.md` (where we are and what's next), `docs/ROADMAP.md` (business truth), `docs/TECH-DESIGN.md` (technical truth), `docs/VERIFY-LOG.md` (provider evidence). If docs conflict, stop and ask Zeyada.

## Non-negotiable rules

1. Follow the roadmap and locked decisions L1-L10. Never change scope or make business/legal/tax decisions. Stop and report conflicts with their ID (D-/Q-/V-/L-number).
2. One numbered task at a time, stages in order. No real payment-provider code before Stage D; Stage C uses only the in-memory fake provider.
3. Layers: web presentation, API routes, services, repositories, domain, external adapters. No database access in the web app or in routes; no SQL outside repositories; no I/O in domain functions; providers only behind interfaces.
4. TypeScript strict; Zod validation; typed `AppError` with stable error codes. No `any`, no empty catch, no TODO without an issue ID, no commented-out code, no console logging, no placeholder data outside tests.
5. Money = integer AUD cents (`bigint`), weight = integer grams, timestamps UTC; business time is `Australia/Brisbane` (UTC+10, no DST). Never floating point for money. Totals are snapshotted at order creation and never recomputed.
6. Forward-only SQL migrations; invariants enforced with CHECK/UNIQUE/NOT NULL/FK; conditional stock updates; never hard-delete financial records.
7. Payments, refunds, transfers, jobs and webhooks are idempotent. Only verified provider webhook events mark a payment successful — never browser input.
8. Deny by default: authentication, roles and resource ownership enforced in the API. Founder routes require the allow-list and are audited; MFA is deferred for the pilot (D-08, 28 November 2026).
9. Minimise personal data; secrets never in code, logs or commits (commit `.env.example`, never `.env`); private bucket with short-lived signed URLs; never store seller identity documents (Stripe handles identity); card data never touches our servers.
10. Tests: table-driven transition tests, money property tests, race tests, authorization matrix per endpoint; real Postgres for integration tests; recorded real provider fixtures for webhooks.
11. Dependencies: exact pinned versions, nothing released in the last 14 days, read the installed types before using an API. New dependencies need evidence and approval in the PR.
12. Every PR: ≤400 changed lines (excluding lockfiles, migrations, generated files); reports files changed, acceptance evidence, deviations, unresolved IDs. Docs update in the same PR as code (schema change = TECH-DESIGN change). Update `docs/BUILD-LOG.md` after every task and `docs/VERIFY-LOG.md` (URLs, dates, quoted facts) before any integration code.

## Never

- Self-approve. Every PR and every stage gate waits for Zeyada's approval.
- Open accounts, accept legal or financial commitments, buy anything, approve founders in-app, purchase domains, or run the pilot — human-only tasks.
- Reintroduce pilot-excluded features (ROADMAP §1.7) or change a locked decision without an ADR and Zeyada's approval.
- Guess provider APIs, fees, laws or taxes — verify against current official sources and record the evidence in `docs/VERIFY-LOG.md`.
