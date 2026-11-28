# ADR-0000: Locked stack and pilot scope (L1-L10)

- Status: Accepted
- Date: 2026-11-25
- Decided by: Zeyada (recorded in ROADMAP §1.1 and TECH-DESIGN §2)

## Context

JustFishd is a fresh whole-fish marketplace for South-East Queensland: one boat, ~10-15 pilot buyers, three founders doing all work, AI-written code. The stack was chosen for small-team operability and evidence-based adoption. Provider facts are recorded in `docs/VERIFY-LOG.md`; business decisions in `docs/ROADMAP.md`; technical detail in `docs/TECH-DESIGN.md`.

## Decision

- Web-only, one codebase: Next.js (App Router) presentation, separate TypeScript Fastify API, separate worker; pnpm monorepo + Turborepo.
- TypeScript strict throughout; Zod contracts in `packages/contracts` as the single source of truth; generated OpenAPI.
- Postgres on Railway (Singapore region), Drizzle ORM, forward-only migrations; pg-boss jobs in the same Postgres; PITR enabled at production provisioning.
- Clerk auth: email one-time code + Google sign-in; founder allow-list; MFA requires the Pro plan (US$20/mo annual) and is enabled before live money (VERIFY-LOG V-CLERK).
- Stripe Connect Express with separate charges and transfers; test mode first; no live payment code before Stage D.
- Private Railway Bucket, short-lived signed URLs; no seller identity documents on our servers.
- Money in integer cents, weight in integer grams, UTC storage, `Australia/Brisbane` business rules (no DST).
- Pilot scope: pickup only. Delivery (P1/P2), weekly share (post-pilot) and back-office (P3) are designed but deferred (D-02/D-03/D-04).
- Any change to this ADR requires a new ADR and Zeyada's approval.

## Consequences

- Small infrastructure footprint: Railway + Clerk + Stripe + one email provider; no fleet, no separate queue server, no identity-document storage.
- Post-pilot features extend schemas and machines already specified in TECH-DESIGN §§5.2, 6.2, 6.3 — no redesign needed.
- Node runtime: 26 LTS in CI/Railway, ≥24 allowed locally (VERIFY-LOG V-RUNTIME).
