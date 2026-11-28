# JustFishd — Verification Log

Per TECH-DESIGN §§9/12: every provider or infrastructure fact must be recorded here (date, official URLs, quoted facts) **before** any adapter or integration code is written. No integration code without an entry. Re-verify at every stage gate.

## V-RAILWAY — Railway capabilities (Stage 0)

- Verified: 18 November 2026, by AI (Qoder) for Zeyada.
- Sources (fetched 2026-11-18):
  - Regions: https://docs.railway.com/deployments/regions
  - PITR: https://docs.railway.com/volumes/point-in-time-recovery
  - Buckets: https://docs.railway.com/storage-buckets

Facts:

1. **Singapore region available.** Region table lists `Southeast Asia Metal | Singapore | asia-southeast1-eqsg3a`. Region changes cause no downtime except for services with attached volumes (volume migration needed).
2. **Postgres PITR exists and is one-click.** From the Backups tab, "Enable PITR"; the image archives every WAL segment to a Railway bucket via pgBackRest, with a full base backup weekly and differential daily. "The last 4 full backups are retained, giving you a restore window of roughly 4 weeks."
3. **Restore is non-destructive.** Picking a timestamp "provisions a brand-new Postgres service alongside the source… The source service is never touched." Cutover (swapping connection strings to the restored fork) is a manual step.
4. **No separate PITR fee.** "PITR is billed through two existing meters — there's no separate PITR fee": bucket storage for the archive plus network egress for uploads. Everything is compressed (zstd); idle databases are nearly free; restore downloads are free ("bucket egress isn't charged").
5. **Limitation: coverage is not retroactive.** "The available restore window starts from the first post-enable base backup" — enable PITR at production provisioning, not later.
6. **Limitation: no minor-version pinning with PITR.** Keep the Postgres image on a major tag (e.g. `postgres-ssl:16`), not `16.x`.
7. **Buckets are private by default.** "Railway Buckets are private, meaning you can only edit and upload your files by authenticating with the bucket's credentials." Public access requires a proxy or presigned URLs — matches our signed-URL/backend-proxy design.

Implications for JustFishd: Stage F enables PITR on the production Postgres before live money (TF.1) and runs the restore drill (TF.2). Enable PITR when the production database is first provisioned so coverage starts immediately. Keep the Postgres image on a major tag. Pilot-scale cost is negligible (compressed WAL, idle ≈ free). V-RAILWAY is satisfied for Stage 0; the restore drill itself remains a Stage F task (tracker #38).

### V-RAILWAY addendum — staging configuration format (Stage 1)

- Verified: 27 November 2026, by AI (Qoder), before writing `.railway/railway.ts`.
- Sources (fetched 2026-11-27): https://docs.railway.com/develop/config-as-code and https://docs.railway.com/infrastructure-as-code

Facts:

1. **Config as Code (`railway.json`/`railway.toml`) is deprecated** and "New services cannot opt into Config as Code", with a hard cutoff of 2027-01-01 — we therefore use Infrastructure as Code.
2. **IaC file is `.railway/railway.ts`**, one file per project, using `import { defineRailway, project, service, postgres } from "railway/iac"` and the `railway` npm package (pinned 3.16.0). Applied with the Railway CLI: `railway config plan` then `railway config apply`.
3. **Service keys** (from the docs and the installed `railway@3.16.0` types): `build` (string command), `start`, `healthcheck` (path), `env` (variable map). Postgres resource via `postgres("postgres", { region })`; its URL is referenced as `db.env.DATABASE_URL`.
4. **GitHub Actions integration** exists (`railwayapp/config@v1` plans on PR, applies on merge, needs `RAILWAY_TOKEN` repo secret) — adopted when staging deployment is set up.

### V-DOCKER-PG18 — local Postgres 18 Docker volume path (Stage 1)

- Verified: 27 November 2026, by AI (Qoder), before writing `docker-compose.yml`.
- Sources: [docker-library/postgres issue #1370](https://github.com/docker-library/postgres/issues/1370) and [Docker forums](https://forums.docker.com/t/mysterious-docker-issue-with-postgres/149898) (26 September 2025).

Fact: in the official `postgres:18` image, `/var/lib/postgresql/data` is now a symbolic link and the declared VOLUME moved to `/var/lib/postgresql`. Mounts must target `/var/lib/postgresql`, otherwise data is not persisted. Our `docker-compose.yml` mounts the named volume there. Railway manages its own Postgres, so this only affects local development and CI (CI uses an ephemeral container without a volume).

## V-PHOTO — listing photo limits (Stage B)

- Decided: 18 November 2026 (delegated by Zeyada to AI; values in D-07 / ROADMAP §2.11).
- Values: accept JPEG/PNG/WebP, max 10 MB upload; server-side resize to 1600 px longest edge, JPEG quality 80, EXIF/GPS metadata stripped; reject HEIC and images under 400 px longest edge; exactly one required photo per listing; private bucket, random object keys, signed URLs 15-minute TTL, `Cache-Control: private, max-age=300`.
- Rationale: phone browsers (including iPhone Safari) convert HEIC to JPEG on web upload, so JPEG/PNG/WebP covers real devices; server-side resize keeps bucket egress and page loads small (typical result 100-400 KB); stripping EXIF removes GPS location from fisher photos.
- HEIC note (verified 25 November 2026): iOS Safari converts HEIC to JPEG when picking from the Photos library in a web upload ([Stack Overflow 64093027](https://stackoverflow.com/questions/64093027/is-it-possible-to-make-ios-safari-upload-original-heic-photos-without-jpeg-conve), [Hacker News 23260987](https://news.ycombinator.com/item?id=23260987)); "Save to Files" can preserve HEIC, so rejecting HEIC stays as a defensive rule.

## V-CLERK — Clerk plan, price and MFA (Stage 0)

- Verified: 25 November 2026, by AI (Qoder) for Zeyada.
- Source (fetched 2026-11-25): https://clerk.com/pricing

Facts:

1. **Free "Hobby" plan is production-ready and far bigger than the pilot needs.** "50,000 MRU limit per app"; "No credit card required"; unlimited applications; custom domain. Billing is on Monthly Retained Users (a user counts only if they return 24+ hours after signing up).
2. **Email codes and Google sign-in are on the free plan.** "Email codes. Authenticate with a six-digit code sent to the user's email. Yes | Yes | Yes"; "Social connections. Let users sign in with social providers like Google, GitHub, or Facebook. Up to 3 | Unlimited | Unlimited" — Google is covered by the free 3 social connections.
3. **MFA is NOT on the free plan.** "Multifactor authentication (MFA). Allow users to enable multifactor authentication with authenticator applications, SMS codes, and backup codes. No | Yes | Yes" — requires Pro. This confirms L10's "paid plan for founder MFA".
4. **Pro costs US$25/mo monthly or US$20/mo billed annually** and includes MFA, removing Clerk branding, custom email templates, custom session lifetime, user bans and blocklists.
5. **Pro features are testable in development for free.** "All of our Pro tier features are available to try in the development instance of your application."
6. **Hobby session lifetime is fixed at 7 days**; custom session lifetime requires Pro.

Implications: the pilot (≤100 users) runs on the free Hobby plan. Decided 28 November 2026 (Zeyada, D-08): founder admin uses the allow-list only — **no founder MFA in the pilot**. Revisit MFA (Pro, US$20/mo annual) at the Stage F gate. Account opening remains Zeyada's (human-only).

## B2-EVIDENCE — the weekly share pattern is proven elsewhere (business evidence behind D-02b)

- Recorded: 25 November 2026 (supports the "only adopt ideas proven elsewhere" rule).
- Skipper Otto (Vancouver community-supported fishery): "Skipper Otto now has 8,000 subscribers" — magiccanoe.org, 22 July 2025: https://magiccanoe.org/subscriptions-to-the-sea/
- Skipper Otto growth trajectory: 43 subscribers year 1, 230 year 2 — savouritall.com, 5 June 2014: https://savouritall.com/2014/06/05/from-a-small-boat-in-the-pacific-ocean-to-land-locked-alberta-how-skipperotto-csf-feeds-our-appetite-for-ocean_wise-fish/
- Current (2026): "70 independent fish harvesters… supported by thousands of member households across Canada" — skipperotto.com, 2 October 2026: https://skipperotto.com/buying-canadian-seafood-its-about-more-than-where-your-food-comes-from/
- Note: Skipper Otto includes pre-purchase ("Each member pre-purchases", Global News 2022) — D-02b deliberately avoids prepayment and starts with free follower notifications; the recurring-demand pattern is the proven part.

## V-RUNTIME — Node.js LTS and runtime pinning (Stage 0)

- Verified: 25 November 2026, by AI (Qoder) for Zeyada.
- Sources (fetched 2026-11-25): https://nodejs.org/en/about/previous-releases and the Node.js release schedule (https://nodejs.org/en/about/releases).

Facts:

1. **Node 26 ("Lithium") is Active LTS since 28 October 2026**; Node 24 is Maintenance LTS from October 2026.
2. **Annual release cadence:** Node 27 became Current in October 2026 and reaches LTS in October 2027.
3. Local machine runs Node 24.x — compatible, but outside the recommended Active LTS line.

Implications: CI and Railway target Node 26 LTS; local development allows ≥24. Fastify, Next.js and the rest of L10 are runtime-agnostic within that range. Zeyada upgrades local Node to 26 when convenient (not a blocker).

## V-ACTIONS — GitHub Actions runtime removal and action versions (Stage 1)

- Verified: 28 November 2026, by AI (Qoder), after CI run #1 failed in every job at the `actions/setup-node@v4` step.
- Sources (fetched 2026-11-28): https://github.com/gitleaks/gitleaks-action/releases/tag/v3.0.0 (published 2026-05-30); https://api.github.com/repos/actions/setup-node/releases; https://api.github.com/repos/actions/checkout/releases; https://api.github.com/repos/mozeyada/justfishd/actions/runs/46089171827/jobs

Facts:

1. **The Node 20 runtime was removed from GitHub-hosted runners on 16 September 2026.** gitleaks-action v3.0.0 release notes (published 2026-05-30): "September 16, 2026: Node 20 is removed from GitHub-hosted runners entirely. `gitleaks-action@v2` stops working regardless of any opt-out flag." Actions still on the Node 20 runtime (our `actions/setup-node@v4`, `gitleaks/gitleaks-action@v2`; `actions/checkout@v4` is the same class) fail or are at immediate risk.
2. **CI run #1 evidence** (2026-11-28, commit `d21c4d2`): all four jobs (quality, build, migrations, worker) failed at `Run actions/setup-node@v4`, every subsequent step skipped.
3. **Replacement versions (all published ≥14 days before the 2026-11-13 cutoff):** `actions/setup-node` v7.1.0 (published 2026-10-08, Node 24 runtime); `actions/checkout` v7.0.1 (published 2026-07-20); `gitleaks/gitleaks-action` v3.0.0 (published 2026-05-30, "runtime `node20` → `node24`", "No changes to inputs, outputs, or behavior").
4. **CI run #2 evidence** (2026-11-28, commit `1324489`): all four jobs failed at the setup-node@v7 step with the annotation "Unable to locate executable file: pnpm. Please verify either the file path exists or the file can be found within a directory specified by the PATH environment variable." — `cache: pnpm` requires the pnpm binary when setup-node runs, but our workflow only ran `corepack enable` *after* setup-node.
5. **Corepack is not distributed with Node 25+.** "Corepack is distributed with Node.js from version 14.19.0 up to (but not including) 25.0.0" (Node.js corepack docs, and the TSC vote reported 19 March 2025: https://socket.dev/blog/node-js-tsc-votes-to-stop-distributing-corepack). Node 26 (our CI runtime) therefore has no corepack — the `corepack enable` step would have failed next even with the cache fixed.
6. **`pnpm/action-setup` v6.1.1** (published 2026-11-03, ≥14 days) installs pnpm before setup-node; combined with `version: 12.23.0` (the exact `packageManager` pin) and `cache: pnpm`, this is the supported pattern.

Implications: `.github/workflows/ci.yml` now pins checkout@v7, pnpm/action-setup@v6 (pnpm 12.23.0), setup-node@v7 and gitleaks-action@v3, with no corepack usage. Any future action added to CI must not use the Node 20 runtime and must not rely on corepack under Node 25+.

## V-GITLEAKS — gitleaks license and maintenance status (Stage 1)

- Verified: 28 November 2026, by AI (Qoder), closing the audit's gitleaks license question.
- Sources (fetched 2026-11-28): https://raw.githubusercontent.com/gitleaks/gitleaks/master/LICENSE (fetched 2026-11-28) and https://github.com/gitleaks/gitleaks

Facts:

1. **gitleaks is MIT licensed.** LICENSE header: "MIT License / Copyright (c) 2019 Zachary Rice". An earlier claim that it was GPL was wrong; MIT imposes no copyleft or usage restriction, so the license is fine for a personal-account GitHub repo and an org alike.
2. **Maintenance status:** the gitleaks README states "Gitleaks is feature complete. I'm not merging new features into Gitleaks. Future releases will be security patches only." — acceptable for a CI secret scanner; the gitleaks-action v3 migration keeps the action itself current.

Implications: no change needed for the license; the repo living under Zeyada's personal account (mozeyada/justfishd) is not a problem for running gitleaks in CI.

## Pending (no code until entries exist)

| ID | Item | Owner | Due |
|---|---|---|---|
| V-CLERK | Verified 25 November 2026 (entry above); remaining: Zeyada opens the Clerk account | Zeyada | Stage 0 |
| V-EMAIL | Transactional email provider pricing | Zeyada (open account) + AI (record evidence) | Before purchase / Stage C emails |
| V-DISPATCH | Dispatch provider terms, food-transport compliance, per-order cost | Zeyada | Before Stage G (P2) |
