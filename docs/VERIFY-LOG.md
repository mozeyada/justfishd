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

### V-RAILWAY addendum — backups and plan gating (Stage B)

- Verified: 6 December 2026, by AI (Qoder), in answer to Zeyada's question about the staging Postgres volume ("This service's volume does not have any backups").
- Sources (fetched 2026-12-06):
  - Backups: https://docs.railway.com/reference/backups
  - Plans: https://docs.railway.com/pricing/plans
  - Free plan/Trial: https://docs.railway.com/pricing/free-plan
  - Marketing pricing: https://railway.com/pricing
  - **The product dashboard itself** (authoritative): staging Postgres service → Backups tab, observed by Zeyada on 2026-12-06.

Facts:

1. **The docs describe backups without a plan gate.** "When a [volume] is mounted to a service, backups can be manually created, deleted and restored. And they can also be scheduled to run on a Daily / Weekly / Monthly schedule" (Daily kept 6 days, Weekly 27 days, Monthly 89 days). No Pro requirement appears on the Backups, Plans, or Free-plan pages.
2. **Backups are usage-billed like volumes.** "Backups are incremental and Copy-on-Write… Backups follow the same pricing as Volumes." Volume Storage is $0.15 / GB / month.
3. **Backup caveats.** "Wiping a volume deletes all backups." "Backups can only be restored into the same project + environment."
4. **The product dashboard gates backup creation behind Pro** — the docs are incomplete here, and the dashboard is authoritative. Backups tab on the staging Postgres (Trial plan), verbatim: "You can view, restore, and delete existing backups. Upgrade to Pro to create new backups, set up automated schedules, or enable point-in-time recovery." So creating backups, scheduling them, and PITR all require Pro ($20/month per workspace). Trial carries Hobby features, so Hobby is gated too.
5. **Trial data retention and sleep.** "Railway deletes stateful volumes created by Trial accounts 30 days after the expiration of your credits." Free-plan services sleep when idle; "Hobby and above run always-on" (railway.com/pricing).

Implications for JustFishd: backup creation, schedules and PITR require Pro. Staging (Trial, disposable data) needs nothing now. Before pilot launch, the production workspace needs Pro to satisfy ROADMAP TF.1 (PITR enabled before live money, Stage F). The cheaper alternative — Hobby ($5/month) plus a nightly pg_dump job to the Railway Bucket — has no PITR and deviates from TF.1, so it would need an ADR and Zeyada's approval. Decision deferred to pilot time (her call).

### V-DOCKER-PG18 — local Postgres 18 Docker volume path (Stage 1)

- Verified: 27 November 2026, by AI (Qoder), before writing `docker-compose.yml`.
- Sources: [docker-library/postgres issue #1370](https://github.com/docker-library/postgres/issues/1370) and [Docker forums](https://forums.docker.com/t/mysterious-docker-issue-with-postgres/149898) (26 September 2025).

Fact: in the official `postgres:18` image, `/var/lib/postgresql/data` is now a symbolic link and the declared VOLUME moved to `/var/lib/postgresql`. Mounts must target `/var/lib/postgresql`, otherwise data is not persisted. Our `docker-compose.yml` mounts the named volume there. Railway manages its own Postgres, so this only affects local development and CI (CI uses an ephemeral container without a volume).

## V-FISHER addendum — commercial fishery symbols, N1/N2 cancelled (Stage B)

- Verified: 28 November 2026, by AI (Qoder) for Zeyada, answering the open question in Tamer's Golden List workbook ("N1/N2 not shown in the current FishNet symbol list").
- Source (fetched 2026-11-28): [Business Queensland — Operating a net fishery](https://www.business.qld.gov.au/industries/farms-fishing-forestry/fisheries/commercial/profile/net/operate) (page states "Last reviewed: 28 Jul 2025; Last updated: 29 Jul 2025"). Secondary: [DPI policy register — Allocation of N15 net fishery symbols (no. 15)](https://www.dpi.qld.gov.au/_shared-content/policy-register/policy-register-pdf?getdoc=6647&name=allocation-n15-fishery-symbol-policy.pdf).

Facts:

1. **N1 and N2 are cancelled.** "N1, N2, N4 and S symbols are no longer valid from 1 January 2024" (Business Queensland, under "Cancelled symbols"). That is why they are absent from the current FishNet symbol list — Tamer's workbook flag was correct.
2. **N15 replaced them in management region 5.** "The N15 is the replacement fishery symbol that authorises commercial net fishing in management region 5, impacted by the retirement of N1, N2…" (DPI policy register, 21 December 2023).
3. **Current net fishery symbols (same page):** East coast — N10 (tunnel nets), N11 (small-mesh nets), N15 (large-mesh nets, management region 5), NX (limited-life large-mesh, regions 2–4); Ocean beach — K1–K8; Gulf of Carpentaria — N3 (no. 1, large-mesh inshore), N11 (small-mesh), N12 and N13 (offshore large-mesh).
4. **Consequence for the Golden List workbook filter:** drop N1/N2 from the FishNet "Match ANY" symbol filter; N11 is current and correct; L1/L2/L3 line symbols are unaffected (net-fishery cancellations only). A fisher selling pilot fish today cannot hold N1/N2 — any such listing would be a stale record.
5. Note: `fishnet.fisheries.qld.gov.au/public/symbols` renders its list via JavaScript (no static content to cite); the Business Queensland page above is the citable static source for the symbol list.

## V-FISHER requirements — fisher licences and Safe Food accreditation (Stage B)

- Verified: 28 November 2026, by AI (Qoder) for Zeyada, closing the V-FISHER prerequisite: what a pilot seller must hold to sell their catch.
- Sources (fetched 2026-11-28): [Safe Food QLD — Seafood food safety scheme](https://www.safefood.qld.gov.au/food-business/want-sell-supply/seafood-scheme/) (page dateModified 2026-11-05), [Safe Food QLD — Commercial Fishing Vessel (Producer)](https://www.safefood.qld.gov.au/food-business/want-sell-supply/seafood-scheme/seafood-commercial-fishing-boat-producer/) (dateModified 2026-07-22), [Safe Food QLD — Wild Animal Harvester (Seafood)](https://www.safefood.qld.gov.au/food-business/want-sell-supply/seafood-scheme/wild-animal-harvester-seafood/) (dateModified 2026-06-26).

Facts:

1. **Fisheries licences.** Both Safe Food accreditation pages require, with the application: "A Primary Commercial Fishing Licence with the relevant fisheries symbols, and a Commercial Fisher Licence for the person in charge of fishing activities from Fisheries Queensland."
2. **Accreditation is triggered by commercial fishing itself.** The scheme page lists "commercial fishing" under "You need accreditation for these activities if you plan to supply or sell seafood".
3. **Which accreditation depends on onboard processing.** "If you catch seafood and carry out activities such as gutting, gilling, filleting and/or cooking onboard a commercial fishing vessel, you must have accreditation" (Commercial Fishing Vessel (Producer) page). "If you catch, collect, harvest or pick live seafood or whole, green seafood, and do not process it onboard your vessel, you must have accreditation" (Wild Animal Harvester page).
4. **The retail-only exemption does not cover fishers.** The scheme page exempts "selling seafood at retail only, if you do not also supply or distribute seafood in other ways" — that covers pure retailers, not the fisher producing the catch; both accreditation pages state "You must have Safe Food accreditation for commercial fishing activities in Queensland, even if you are export registered, and you only export product overseas."
5. **Consequence for JustFishd:** every pilot seller must hold (a) a PCFL with relevant fishery symbols, (b) a commercial fisher licence (or be the person in charge under one), and (c) an active Safe Food seafood accreditation — Wild Animal Harvester if they sell whole/green seafood, Commercial Fishing Vessel (Producer) if they gut/gill/fillet/cook onboard. Tamer's Golden List workbook pairing (fishing authority × active SFPQ accreditation) is the correct eligibility check.
6. Data source for the workbook: the [Safe Food public accreditation register](https://hub.safefood.qld.gov.au/registry/) lists accreditation holders. Safe Food's phone line (1800 300 815) is the channel if the founders want written confirmation of the retail-only exemption scope.

## V-DOCKET — wholesale sales dockets do not apply to pilot consumer sales (Stage B)

- Verified: 28 November 2026, by AI (Qoder) for Zeyada, closing the V-DOCKET prerequisite: current sales-docket rules for the pilot transaction type (fisher sells direct to an end consumer).
- Sources (fetched 2026-11-28): [Business Queensland — Wholesale sales dockets](https://www.business.qld.gov.au/industries/farms-fishing-forestry/fisheries/commercial/report/notices/sales-dockets) (page states "Last reviewed: 1 Aug 2025; Last updated: 1 Aug 2025") and the [Fisheries (General) Regulation 2019](https://www.legislation.qld.gov.au/view/whole/html/inforce/2026-09-25/sl-2019-0179), chapter 5 part 4 (ss 109–114), in-force version dated 25 September 2026.

Facts:

1. **The docket part applies only to reseller buyers.** Section 109 (Application of part): "This part applies if— (a) fisheries resources are sold by a person (the seller) to another person (the buyer); and (b) the buyer— (i) is a person engaged in the business of selling fisheries resources by wholesale or retail; and (ii) intends to resell any of the fisheries resources for trade or commerce."
2. **Where it applies** (ss 110–114, mirrored on the Business Queensland page): the seller must give the buyer a signed docket containing the sale particulars — buyer name plus the buyer's Safe Food 9-digit accreditation number (or buyer address if unaccredited); seller name; for a first sale by a fisher, the commercial fisher licence number and the PCFL number under which the fish were taken; sale date (or the date the fish leave the seller's possession if different); the form sold (live/whole/fillets); per-species quantity in kilograms. The seller keeps a copy for 5 years after ceasing to possess the fish; the buyer keeps the docket available for inspection while possessing the fish and for 5 years after.
3. **Consequence for the pilot:** pilot buyers are end consumers who eat the fish — they are not "engaged in the business of selling fisheries resources" and do not "intend to resell … for trade or commerce" — so **no sales docket is required for pilot orders**. The requirement would engage only if JustFishd later serves buyers who resell (restaurants, fishmongers).
4. **Corollary for D-DOCKET:** the planned seller-only CSV export is optional for the pilot; its value is letting a seller self-generate a docket for their own wholesale sales made outside the platform.
5. **Related guardrail confirmed** (Sch 1, "Selling Queensland fisheries resources before second point of sale"): selling QLD-caught fish before the second point of sale is a prescribed act that only the authority holder (or a person acting under the authority, who must give the buyer the authority number) may do. Pilot sellers sell their own catch under their own authority, which is consistent with this; reselling fish bought from someone else would be a different, out-of-scope model.

## D-LC-EVIDENCE — platform default with per-seller cancellation-policy override (Stage B)

- Verified: 28 November 2026, by AI (Qoder) for Zeyada, backing the D-LC decision (default late-cancellation policy with per-seller override).
- Source (searched 2026-11-28): [Airbnb Help Center — Cancellation policies for your home](https://www.airbnb.com/help/article/475). The Help Center documents that Airbnb defines a menu of cancellation policies (Flexible, Moderate, Limited, …) and each host chooses the policy that applies to their own listing — i.e., a platform-defined default set with per-listing override. Third-party summaries confirm the same structure ([Beyond Pricing](https://beyondpricing.com/blog/blog-airbnb-cancellation-policy-for-hosts), 6 November 2026).

Facts:

1. The borrowed pattern is **platform default + per-seller override**, not Airbnb's specific terms: Airbnb's policies govern guest (buyer) cancellations, while JustFishd's D-LC governs seller cancellations. The structure — platform defines sane bounds and a default, each seller picks their own values — is the proven part.
2. JustFishd's D-LC application (decided 28 November 2026, Zeyada): default free cancellation until 24 hours before the pickup window starts, then A$10 per order; per-seller override of cutoff (0–72 h) and penalty (A$0–A$50) for future orders only; founder-reviewable. Recorded in ROADMAP §2.11 and the TECH-DESIGN decision register.

## V-PHOTO — listing photo limits (Stage B)

- Decided: 18 November 2026 (delegated by Zeyada to AI; values in D-07 / ROADMAP §2.11).
- Values: accept JPEG/PNG/WebP, max 10 MB upload; server-side resize to 1600 px longest edge, JPEG quality 80, EXIF/GPS metadata stripped; reject HEIC and images under 400 px longest edge; exactly one required photo per listing; private bucket, random object keys, signed URLs 15-minute TTL, `Cache-Control: private, max-age=300`.
- Rationale: phone browsers (including iPhone Safari) convert HEIC to JPEG on web upload, so JPEG/PNG/WebP covers real devices; server-side resize keeps bucket egress and page loads small (typical result 100-400 KB); stripping EXIF removes GPS location from fisher photos.
- HEIC note (verified 25 November 2026): iOS Safari converts HEIC to JPEG when picking from the Photos library in a web upload ([Stack Overflow 64093027](https://stackoverflow.com/questions/64093027/is-it-possible-to-make-ios-safari-upload-original-heic-photos-without-jpeg-conve), [Hacker News 23260987](https://news.ycombinator.com/item?id=23260987)); "Save to Files" can preserve HEIC, so rejecting HEIC stays as a defensive rule.

## V-SHARP — image processing library for the V-PHOTO pipeline (Stage B, TB.7)

- Verified: 29 November 2026, by AI (Qoder) for Zeyada, before any integration code (guardrail §12.2).
- Version: **sharp 0.35.5** — npm registry publish date 2026-09-27 (registry `time` metadata, queried 2026-11-29); latest 0.35.6 was published 2026-11-28, inside the 14-day rule-11 window, so 0.35.5 is pinned. Apache-2.0 licensed.
- Sources (fetched 2026-11-29): official API docs https://sharp.pixelplumbing.com/api-resize and https://sharp.pixelplumbing.com/api-output, plus the installed 0.35.5 type definitions.

Facts:

1. **Resize to fit with no upscaling.** `resize`: "`inside`: Preserving aspect ratio, resize the image to be as large as possible while ensuring its dimensions are less than or equal to both those specified." `withoutEnlargement` (default false): "Do not scale up if the width _or_ height are already less than the target dimensions". The documented example `resize(200, 200, { fit: 'inside', withoutEnlargement: true }).toFormat('jpeg')` yields "JPEG image data no wider and no higher than 200 pixels and no larger than the input image" — the exact V-PHOTO 1600 px longest-edge behaviour.
2. **EXIF/GPS/metadata stripped by default.** `toBuffer`: "By default all metadata will be removed, which includes EXIF-based orientation." `keepMetadata` (the opt-in): "The default behaviour, when `keepMetadata` is not used, is to convert to the device-independent sRGB colour space and strip all metadata, including the removal of any ICC profile." So the V-PHOTO EXIF/GPS stripping needs no extra call — we simply never call keep*/with* metadata.
3. **EXIF orientation must be applied to the pixels before stripping** (otherwise stripping the Orientation tag leaves sideways photos). `rotate()` defaults to `angle=auto`: "auto-rotate based on EXIF orientation" and `autoOrient()` is "Alias for calling `rotate()` with no arguments, which orients the image based on EXIF orientation." The pipeline therefore calls `.rotate()` first; the stripped tag is then harmless.
4. **JPEG quality 80.** `jpeg([options])`: `quality` "integer 1-100", **default `80`** — matches V-PHOTO exactly; the pipeline sets `{ quality: 80 }` explicitly.
5. **Input size check.** `metadata()` returns `width`/`height` ("EXIF orientation is not taken into consideration") for the <400 px longest-edge rejection, and `autoOrient.width/height` ("EXIF orientation is taken into consideration") — the orientation-aware pair is used for the V-PHOTO minimum.

Implications: one sharp pipeline implements the whole V-PHOTO server-side transform (rotate → resize-inside 1600 no-enlarge → jpeg q80 → strip). **Approved by Zeyada on 2026-12-02** (rule-11 new-dependency approval, granted during the TB.7 PR review).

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

## V-CLERK-SDK — Clerk SDK versions and integration facts (Stage A, TA.1b)

- Verified: 28 November 2026, by AI (Qoder), before writing any Clerk adapter/integration code. Zeyada created the Clerk application the same day (dashboard wizard; keys added to local `.env` by her — never committed).
- Sources (fetched 2026-11-28):
  - Next.js quickstart: https://clerk.com/docs/quickstarts/nextjs
  - clerkMiddleware reference: https://clerk.com/docs/reference/nextjs/clerk-middleware
  - Backend token verification: https://clerk.com/docs/references/backend/authenticate-request
  - Manual JWT verification: https://clerk.com/docs/guides/sessions/manual-jwt-verification
  - Google social connection: https://clerk.com/docs/authentication/social-connections/google
  - npm registry (versions/dates): https://registry.npmjs.org/@clerk/nextjs, https://registry.npmjs.org/@clerk/backend
  - Installed package types read before use: `@clerk/backend@3.29.0`, `@clerk/nextjs@7.10.0`, `@clerk/shared@4.50.0` (rule 11).

Facts:

1. **Versions pinned (14-day rule, cutoff 2026-11-14):** `@clerk/nextjs@7.10.0` (published 2026-11-14) and `@clerk/backend@3.29.0` (published 2026-11-14). Newer releases (7.10.10 / 3.33.1, published 2026-11-25) are excluded by the rule. `@clerk/nextjs@7.10.0` depends on `@clerk/backend@^3.29.0`, so the api pin (3.29.0) is exactly the version the web SDK expects. Peer deps: `next ^16.0.10` (we have 16.4.6), react `~19.3.0-0` (we have 19.3.1), node `>=20.9.0`.
2. **Middleware file naming:** "If you're using Next.js ≤15, name your file `middleware.ts` instead of `proxy.ts`. The code itself remains the same; only the filename changes. Create a `proxy.ts` file at the root of your project, or in your `src/` directory if you have one." We are on Next 16.4.6 → `apps/web/src/proxy.ts`.
3. **Official matcher** (quoted from the clerkMiddleware reference): `'/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)'`, `'/(api|trpc)(.*)'`, `'/__clerk/(.*)'`.
4. **Middleware is not for authorization:** "Middleware is not the best place to protect routes. Instead, protect access as close to the resource as possible…" — matches our design: the Fastify API enforces roles/ownership (TA.3); the web proxy only runs session sync. Also: "`createRouteMatcher()` is deprecated" — not used.
5. **Backend verification:** the documented API is `authenticateRequest()`; it "requires `publishableKey` to be set unless `acceptsToken` is set to `'api_key'` or `'m2m_token'`". The lower-level `verifyToken(token, options)` is exported by `@clerk/backend` and requires "either `jwtKey` or `secretKey`" (from the installed `tokens/verify.d.ts` docs) — our Bearer-token-only Fastify adapter uses `verifyToken` with `secretKey` + `authorizedParties`, which needs no publishable key in the API. `authorizedParties` is explicitly recommended: "For better security, it's highly recommended to explicitly set the `authorizedParties` option… Not setting this value can open your application to CSRF attacks."
6. **Session token claims** (manual-jwt-verification page): the documented claims are `azp`, `exp`, `nbf` (+ `sts` for Organizations). The docs do **not** document an `email` claim; the installed `JwtPayload` type (`@clerk/shared` `jwtv2.d.ts`) has `sub`, `sid`, `iss`, `azp`, `exp`, `iat`, `nbf` plus an index signature. Therefore the adapter takes `userId` from `sub` and resolves email from a string `email` claim when present, otherwise from `users.getUser(userId).primaryEmailAddress` (installed type `UserApi.d.ts`: `getUser(userId: string): Promise<User>`; `User.d.ts`: `get primaryEmailAddress(): EmailAddress | null`). `TokenVerificationError` is not re-exported from the package index, so the adapter maps **any** `verifyToken` failure to `UNAUTHORIZED` (fail-closed deny).
7. **Google social (dev):** "For _development instances_, Clerk uses preconfigured shared OAuth credentials and redirect URIs—no other configuration is needed." Dashboard path: SSO connections → Add connection → For all users → Google. **Production requires custom Google Cloud Console OAuth credentials** (client id/secret + authorized origins/redirects) — a human task before live, plus Google's "In production" publishing status.
8. **Clerk CLI init not used (deviation):** the current quickstart states "Setup is `npx -y clerk@latest init`… Do not install `@clerk/nextjs` or hand-write setup unless it has run and failed". Our case: the Clerk application was already created by Zeyada in the dashboard (keys in her possession), the repo is a pnpm monorepo with the web in `apps/web` and a root `.env`, and the API is Fastify (not a Next.js route handler) — so we followed the documented manual fallback (Step 4/5 of the quickstart: install `@clerk/nextjs`, create the middleware/proxy file, wrap with `<ClerkProvider>`) instead of the CLI. Recorded as a deviation for the PR review.

Implications for JustFishd: TA.1b pins the two Clerk packages at 7.10.0/3.29.0; the web runs `clerkMiddleware()` (session sync only) from `src/proxy.ts`; the API verifies Bearer tokens through `verifyToken` with `authorizedParties`; Google sign-in works on the dev instance with Clerk's shared credentials and needs Zeyada's Google Cloud credentials before production (Stage F pre-live list).

### V-CLERK-SDK addendum — live verification results (TA.1b, 28 November 2026)

- Verified live on the local dev instance (`superb-wasp-1736.clerk.accounts.dev`) with real keys, Zeyada's account, and a real email-code sign-in on http://localhost:3000.

Facts:

1. **End-to-end chain proven.** Browser sign-in → session token → Fastify `verifyToken(secretKey, authorizedParties)` → adapter email resolution → request proceeds (404 `NOT_FOUND` on the unknown probe route in ~450 ms, versus 401 `UNAUTHORIZED` for garbage tokens). The observed session JWT carries `azp=http://localhost:3000`, `iss=https://superb-wasp-1736.clerk.accounts.dev`, `sub`, `sid`, `sts=active`, `fva`, `nbf/iat/exp` — and **no `email` claim**, confirming the adapter's `users.getUser(userId).primaryEmailAddress` fallback ran live (the request would have 401'd otherwise).
2. **Session token TTL is 60 seconds** (`exp − iat = 60` across three minted tokens). Several 401s during manual verification were `token-expired` (`_TokenVerificationError`, reason `token-expired`) from the gap between minting and use — not adapter failures. Any test tooling that mints a session token must use it within 60 s.
3. **Backend "testing tokens" are not session tokens.** `client.testingTokens.createTestingToken()` (installed `@clerk/backend@3.29.0` `TestingTokenAPI`) produces a token the API correctly rejects with 401 — it cannot stand in for a real session in API tests.
4. **Without a publishable key, ClerkProvider fails every page at runtime** with `throwMissingPublishableKeyError` (HTTP 500) — fail-closed; `next build` still passes without any Clerk keys, so CI needs no placeholder keys.
5. **`next dev` rewrites `apps/web/next-env.d.ts`** to import `.next/dev/types/...` while `next build` writes `.next/types/...`; plain `tsc` does not error on the missing generated imports (verified empirically), so either variant is CI-safe — the committed file keeps the build variant.

Implications: TA.1b is verified; Stage B+ integration tests that need real session tokens must mint and use them within the 60 s TTL (or mint via a browser automation session). No code changes resulted from the live run.

### V-CI-AUDIT — cross-spawn override (CI fix, 2 December 2026)

- Trigger: GitHub CI run 46871054351 (head 32824d3) failed in the `quality` job at the `pnpm audit --audit-level high` step. Reproduced locally: 4 findings, 1 critical (cross-spawn), 3 moderate (esbuild, minimatch ×2). The gitleaks step never ran on the failed runs because the audit step fails first.

Facts:

1. **Critical advisory GHSA-ghv9-86vm-4v8m**: "cross-spawn: Command injection on Windows when spawning batch files" — published 2026-12-01T02:58:48Z, severity critical (GitHub advisory API). Vulnerable `>=7.0.0 <7.1.0`, patched `>=7.1.0`. Installed copy: cross-spawn 7.0.6 via `eslint@10.14.0` (declared range `^7.0.6`).
2. **Registry publish dates** (npm `cross-spawn` `time` field): 7.1.0 2026-11-28T18:48:48Z, 7.1.1 2026-11-28T23:09:49Z, 7.1.2 2026-11-29T03:57:00Z, 8.0.0 2026-11-29T05:12:21Z. Chosen: **7.1.2** — latest 7.1 patch line, still satisfies eslint's `^7.0.6`.
3. **Rule-11 exception (approved):** 7.1.2 was 3 days old on 2026-12-02, inside the "nothing released in the last 14 days" window. Zeyada approved the exception on 2026-12-02 instead of leaving the CI gate red for ~11 days. Mitigating facts: the advisory is Windows-only; our CI runs ubuntu-latest; cross-spawn is dev-time tooling (eslint only); our lint setup never spawns batch files with untrusted input — no reachable vulnerable path in our usage.
4. **Override mechanism:** pnpm 12 no longer reads `pnpm.overrides` from package.json ("The 'pnpm' field in package.json is no longer read by pnpm", per pnpm.io/settings). The override lives at the top level of `pnpm-workspace.yaml` (`overrides: { cross-spawn: 7.1.2 }`). Lockfile re-resolution changed cross-spawn 7.0.6 → 7.1.2 only (+2/-1 packages).
5. **Post-fix audit:** `pnpm audit --audit-level high` exits 0; 3 moderate findings remain, all dev-time tooling, none fail the gate. Assessed and deferred with reasons:
   - **esbuild** GHSA-67mh-4wv8-2f99 (dev-server request leak, `<=0.24.2`, patched `>=0.25.0`): reached via `drizzle-kit@0.31.11 → @esbuild-kit/esm-loader@2.6.5 → @esbuild-kit/core-utils@3.3.2` which pins esbuild 0.18.20; drizzle-kit itself already uses esbuild 0.25.12. The vulnerable copy sits in a deprecated migration helper — forcing an override there needs its own approval.
   - **minimatch** GHSA-g3hv-75wg-m249 (`>=7.0.0 <11.0.1`, patched `>=11.0.1`) and GHSA-c859-jr93-m5j4 (`>=7.4.0 <=11.0.7`, patched `>=11.0.8`): reached via `typescript-eslint@8.72.2 → typescript-estree` (declared range `^10.2.6`, installed 10.2.6). The patched major (11.x) is out of the declared range and itself <14 days old — a forced major bump into typescript-estree needs its own evidence and approval.
6. **Verification on 2026-12-02:** audit gate exit 0; `pnpm format:check` clean; `turbo lint typecheck test build` 18/18; `pnpm test` green; full api suite with real Postgres (`TEST_DATABASE_URL`) 31 files / 273 tests passed (224 unit + 49 integration).
7. **gitleaks:** not runnable locally at check time (Docker daemon down); it runs in CI right after the audit step, has passed on every previous run, and no secret-bearing files changed in this fix.

Implications: the cross-spawn override stays until eslint's own dependency floor moves to a ≥14-day-old patched version; then the override can be dropped. The 3 moderate findings are tracked as assessed-and-deferred, not ignored.

### V-CI-AUDIT addendum — the 1 low finding (audit A-13, 6 December 2026)

- Trigger: the independent audit noted `pnpm audit` reports 1 low + 3 moderate while the log recorded only the 3 moderate. Re-ran `pnpm audit` on 2026-12-06: 1 low + 3 moderate confirmed.

Facts:

1. **Low: minimatch GHSA-3924-r96c-gp9w** ("Proto Key Bypasses Cache-Key Weighting in minimatch's Shared Matcher Cache"). Vulnerable `>=11.0.6 <=11.0.9`, patched `>=11.0.10`. Installed copy: minimatch 11.0.9 via `eslint@10.14.0 → @eslint/config-array@0.23.6` (declared range `^11.0.5`) — dev-time lint tooling only; no runtime path (the runtime minimatch 10.2.6 copy is the two moderate findings already recorded).
2. **Patched version age:** minimatch 11.0.10 published 2026-11-30T19:39:15Z (npm `time` field) — 6 days old on 2026-12-06, inside the rule-11 14-day window, so no bump without approval (same exception pattern as cross-spawn).
3. **Deferral:** assessed-and-deferred. The fix is an in-range `overrides: { minimatch: 11.0.10 }` in `pnpm-workspace.yaml`; eligible from 2026-12-14, or earlier with Zeyada's approval.

Implications: no action until 2026-12-14 (or an approved exception); the low severity, dev-only path and in-range patch make this a scheduled bump, not a risk item.

## V-RATE-LIMIT — @fastify/rate-limit for upload routes (audit A-11, 6 December 2026)

- Verified: 2026-12-06, by AI (Qoder), before writing any rate-limit integration code.
- Sources (fetched 2026-12-06):
  - Official README: https://github.com/fastify/fastify-rate-limit (compatibility table, options, per-route configuration, custom error handling)
  - npm registry metadata: `npm view @fastify/rate-limit` (`time` field, `peerDependencies`, `engines`)
  - Installed package source `node_modules/@fastify/rate-limit@11.3.0/index.js` + `types/index.d.ts` (post-install inspection)

Facts:

1. **Release age (rule 11):** `@fastify/rate-limit@11.3.0` published `2026-11-20T18:38:25.058Z` (npm `time` field) — 16 days old on 2026-12-06, outside the 14-day window. Pinned exact (`--save-exact`).
2. **Fastify v5 compatible.** README compatibility table: "Plugin version `>=10.x` → Fastify version `^5.x`"; our api runs Fastify 5.12.8. No `peerDependencies` and no `engines` declared by the package (npm metadata shows both empty).
3. **Mechanism.** "This plugin will add an `onRequest` hook to check if a client (based on their IP address) has made too many requests in the given `timeWindow`." Defaults: `max` 1000, `timeWindow` `1000 * 60` ms.
4. **Keying and proxies.** Default `keyGenerator` is `(request) => normalizeIP(request.ip, ipv6Subnet)`; "the IP is resolved by fastify using `request.connection.remoteAddress` or `request.headers['x-forwarded-for']` if [trustProxy] option is enabled". We enable `trustProxy: true` (audit A-07), so Railway's `X-Forwarded-For` yields real client IPs per route.
5. **Default over-limit response** is `{statusCode: 429, error: 'Too Many Requests', message: 'Rate limit exceeded, retry in 1 minute'}`. "You can change the response by providing a callback to `errorResponseBuilder` or setting a custom error handler." Installed source (index.js line 384): the plugin sets the limit headers on the reply, then `throw params.errorResponseBuilder(req, respCtx)` with `respCtx = {statusCode: 429, ban, max, ttl, after}` — so a builder that throws our typed `AppError` lands in the app's shared error handler and emits the standard envelope while the plugin's headers are preserved.
6. **Per-route override.** Routes may declare `config: { rateLimit: { max, timeWindow, … } }`; installed source merges it over the global params (`mergeParams(globalParams, routeOptions.config.rateLimit, …)`) and gives the route its own child store — a route with its own config uses the merged config instead of the global one.
7. **Headers.** On exceeding: `x-ratelimit-limit`, `x-ratelimit-remaining: 0`, `x-ratelimit-reset`, and `retry-after` (seconds, from `ttlInSeconds`).
8. **Store.** In-memory per-process store by default (LRU); a Redis store is available for multi-instance deployments (needs `ioredis`). Single-instance staging/pilot is fine with the default; record here before scaling out.

Implications for JustFishd: upload routes get a stricter per-route limit (20/min/IP) and every other route a global default (300/min/IP); both fail with the typed `RATE_LIMITED` envelope (new error code, HTTP 429). Documented in TECH-DESIGN §8.

## V-CORS — @fastify/cors for browser-to-API calls (Stage C pre-flight, TC.3.5, 6 December 2026)

- Verified: 2026-12-06, by AI (Qoder), before writing any CORS integration code.
- Sources (fetched 2026-12-06):
  - Official README: https://github.com/fastify/fastify-cors (compatibility table, origin option forms, preflight behavior, defaults)
  - npm registry metadata: `npm view @fastify/cors@11.4.3 time` (`time` field)
  - Installed package source `node_modules/@fastify/cors@11.4.3/types/index.d.ts` + `index.js` (post-install inspection)

Facts:

1. **Release age (rule 11):** `@fastify/cors@11.4.3` published `2026-11-13T10:29:05.098Z` (npm `time` field) — 23 days old on 2026-12-06, outside the 14-day window. Pinned exact (`--save-exact`).
2. **Fastify v5 compatible.** README compatibility table: "Plugin version `^11.x` → Fastify version `^5.x`"; our api runs Fastify 5.12.8.
3. **Default is wide open.** The `origin` option's special `*` value "allows any origin" and is the default. We therefore always pass an explicit allow-list; never register the plugin with no options.
4. **Origin forms.** `origin` accepts Boolean, String, RegExp, Array of String/RegExp, or a Function: "Set to a function with custom logic. The function takes the request origin as the first parameter and a callback as the second (signature `err [Error | null], origin`). Async-await and promises are supported." Returning `false` from the callback omits the `Access-Control-Allow-Origin` header (request blocked in the browser). We use the callback form to allow-list exact origins from `CORS_ALLOWED_ORIGINS`.
5. **Preflight.** The plugin "adds an `onRequest` hook and a wildcard options route" — OPTIONS preflight is answered by the plugin itself (`preflight` default `true`, `optionsSuccessStatus` default 204, `strictPreflight` default `true`).
6. **`allowedHeaders` default** "reflects the headers specified in the request's Access-Control-Request-Headers header if not specified". We pass an explicit list anyway (`content-type`, `authorization`, `idempotency-key`, `x-request-id`) so the API contract is fixed, not derived from client behavior.
7. **`credentials`** is omitted unless `true`; our browser client uses a bearer token (`Authorization`), not cookies, so credentials stay off.
8. **`methods` default** is the CORS-safelisted `GET,HEAD,POST` — our browser client only uses GET and POST, so the default is kept.

Implications for JustFishd: the api registers `@fastify/cors` with a callback origin allow-list parsed from `CORS_ALLOWED_ORIGINS` (comma-separated, exact match — no regex, no wildcard). Production refuses to boot unless the variable is set explicitly (fail-closed, same pattern as `STORAGE_PROVIDER`/`PAYMENT_PROVIDER`); non-production defaults to `http://localhost:3000`. Documented in TECH-DESIGN §8.

## V-BUCKET — Railway Storage Buckets S3 compatibility + AWS SDK (Stage B, B-01)

- Verified: 2026-12-06, by AI (Qoder), before writing any bucket integration code.
- Sources (fetched 2026-12-06):
  - Official docs: https://docs.railway.com/storage-buckets (URL style, compatibility list, variable references, presigned URLs, encryption)
  - npm registry metadata: `npm view @aws-sdk/client-s3` and `npm view @aws-sdk/s3-request-presigner` (`time` field)
  - Zeyada's bucket credentials panel (screenshotted 2026-12-06): endpoint `https://t3.storageapi.dev`, region `auto`, bucket name `shelved-pocket-hbiexjd54f`

Facts:

1. **S3 compatibility.** "Buckets are fully S3-compatible. You can use them with any S3 client library…" Supported: "Put, Get, Head, Delete objects, List objects, List objects V2, Copy objects, Presigned URLs, Object tagging, Multipart uploads". Not yet supported: server-side encryption, object versioning, object locks, bucket lifecycle configuration.
2. **Private by default.** "Railway Buckets are private, meaning you can only edit and upload your files by authenticating with the bucket's credentials." Serving to end users is via presigned URLs or a backend proxy — exactly our signed-URL design.
3. **URL style.** "Railway Buckets use virtual-hosted–style URLs, where the bucket name appears as the subdomain of the S3 endpoint. This is the standard S3 URL format, and most libraries support it out of the box. In most cases you only need to provide the base endpoint shown in your bucket's Credentials tab (`https://t3.storageapi.dev`) and the client builds the full virtual-hosted URL automatically." → AWS SDK v3 default virtual-hosted style; do NOT set `forcePathStyle` for a newly created bucket. (Older pre-change buckets may need path-style; the Credentials tab states which — ours is new.)
4. **Credentials tab values (Zeyada's bucket, 2026-12-06):** endpoint `https://t3.storageapi.dev`, region `auto`, S3 bucket name `shelved-pocket-hbiexjd54f`, plus an Access Key ID and Secret Access Key. Railway's own variable-reference names for these are `ENDPOINT`, `REGION`, `BUCKET`, `ACCESS_KEY_ID`, `SECRET_ACCESS_KEY`; we use our own explicit five (`BUCKET_ENDPOINT`, `BUCKET_REGION`, `BUCKET_NAME`, `BUCKET_ACCESS_KEY_ID`, `BUCKET_SECRET_ACCESS_KEY`) added to the api service on 2026-12-06 — the code reads them explicitly rather than relying on Railway's auto-injected names.
5. **Encryption.** "Railway Storage Buckets are encrypted at rest."
6. **Release age (rule 11):** `@aws-sdk/client-s3@3.1175.0` published `2026-11-21T01:12:08.441Z` and `@aws-sdk/s3-request-presigner@3.1175.0` published `2026-11-21T01:11:15.765Z` (npm `time` field) — both 15 days old on 2026-12-06, outside the 14-day window. Latest (3.1185.0, 2026-12-04) excluded as 2 days old. Both pinned exact.
7. **Checksum metadata for A-10.** `PutObject`/`HeadObject` carry user metadata (`Metadata`), so the adapter stores the sha256 checksum as object metadata at put and `headObject` echoes it — preserving the A-10 "verify the stored object before recording" contract.

Implications for JustFishd: `S3StorageProvider` implements the existing `StorageProviderPort` (putObject/headObject/signedGetUrl/delete) with `S3Client` (endpoint + region `auto` + credentials, virtual-hosted default) and `getSignedUrl` from `@aws-sdk/s3-request-presigner` (TTL passed by the caller: 900 s photos, 300 s documents). `STORAGE_PROVIDER` env gains `s3`; production keeps refusing to boot unless the provider is set explicitly. **Rule-11 new-dependency approval: granted by Zeyada on 2026-12-06** (both packages exact-pinned at 3.1175.0, published 2026-11-21).

Live verification (2026-12-06): the gated integration test ran against Zeyada's real bucket from this machine — put → head (mime/size/sha256 checksum echoed from object metadata) → signed-URL `fetch` (200, correct bytes) → delete → head `undefined` — all green in 2.7 s.

## Pending (no code until entries exist)

| ID | Item | Owner | Due |
|---|---|---|---|
| V-CLERK | Account opened by Zeyada (28 November 2026); SDK facts in V-CLERK-SDK above | Zeyada (account) + AI (evidence) | Done |
| V-EMAIL | Transactional email provider pricing | Zeyada (open account) + AI (record evidence) | Before purchase / Stage C emails |
| V-DISPATCH | Dispatch provider terms, food-transport compliance, per-order cost | Zeyada | Before Stage G (P2) |
