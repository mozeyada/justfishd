# JustFishd Marketplace — Technical Design and Build Roadmap v2

Updated 25 November 2026. This is the build source of truth for Zeyada. The tracker is the source of truth for owners, progress, launch tasks and pilot feedback. Keep both aligned. Work one stage at a time and record its gate evidence before moving on.

Technical specifics (architecture, data model, state machines, API, integration contracts, anti-hallucination guardrails) are in `docs/TECH-DESIGN.md`. This roadmap wins on business decisions; the design doc wins on technical detail. Conflicts go to Zeyada.

# Part 1: Product and policy

## 1.1 Locked decisions

| ID | Locked decision | Implementation consequence |
|---|---|---|
| L1 | Web only, one codebase: buyer storefront, seller-only portal, founder admin. | Separate route groups, layouts and navigation. Seller access only after approval. |
| L2 | South-East Queensland. Start with one boat and about 10-15 buyers; add sellers up to five later. Whole raw/fresh fish only. No bait, prepared products, processing, platform storage or delivery. | Keep pilot listings and workflows within this scope. |
| L3 | 10% seller commission; 0% buyer service fee. Stripe Connect, test mode first. | Snapshot commission at checkout; no checkout fee for buyer. |
| L4 | AUD in integer cents; weight in integer grams and 100 g steps; display Brisbane time; timestamps stored in UTC. | Use decimal-free arithmetic and `Australia/Brisbane`. |
| L5 | Reserve stock for 10 minutes. Pickup window is 60-240 minutes. Seller proposes the point; founders approve it after permission is recorded. Buyer may cancel within 5 minutes after payment only if not marked ready. No change-of-mind refund after ready. | Only publish at approved points; enforce cancellation rule server-side. |
| L6 | After collection, hold transfer for 24 hours. Transfer seller's 90% only after the issue window, with no hold, and when Stripe funds are available. Cases block transfer. Seller cancellation/no-show/failure to supply means full buyer refund and no seller transfer. For buyer no-show: seller attends through window plus 30 minutes, submits evidence, buyer is notified, wait 24 hours and founder reviews. Seller gets 90% if fish was ready and not resold; otherwise refund buyer. | Do not transfer at scan. Keep case hold separate from order status. |
| L7 | No voluntary GST registration. Track JustFishd turnover monthly. Register within 21 days once the ATO current/projected test at A$75,000 requires it. Keep app GST setting off until registration effective date; then calculate GST inside existing 10% commission. Qualifying fish remains GST-free. | Tie app setting to effective date. Q2 verifies turnover basis and receipt wording. [ATO registration](https://www.ato.gov.au/businesses-and-organisations/gst-excise-and-indirect-taxes/gst/registering-for-gst); [ATO food list](https://www.ato.gov.au/law/view/pdf?DocID=GII%2FGSTIIFL1%2FNAT%2FATO%2F00001&PiT=99991231235958&filename=law%2Fview%2Fpdf%2Fpbr%2Fgstii-fl1c7.pdf). |
| L8 | Refund buyers promptly even if seller transfer cannot be recovered. Track seller recovery separately. | Never make buyer wait for recovery. Attempt transfer reversal and record any shortfall. |
| L9 | Complete v1 exclusions are listed in 1.7. | Do not expand without a founder decision. |
| L10 | Clerk email one-time code and Google sign-in; founder MFA requires Clerk Pro (US$20/mo annual) — verified 25 November 2026, see VERIFY-LOG; the free Hobby plan (50k retained users) covers the pilot. Private Railway Bucket for seller documents/listing photos via short-lived signed URLs or backend proxy; originals in OneDrive `02_Supply_and_Fishers`; no seller identity documents (Stripe handles identity). Railway Postgres with PITR and restore drill before live money. Railway Singapore hosting; privacy policy states offshore storage. pnpm monorepo; Next.js presentation only; separate TypeScript API and worker; Postgres/Drizzle; pg-boss; Stripe Connect Express with separate charges and transfers. Changes need ADR and Zeyada approval. | Record choices in tracker. Verify current Clerk production/MFA price before Stage 0 closes. No live payment code before Stage D. |

The project folder and the product/company name are both `JustFishd`. Q6 spelling decided by Zeyada on 18 November 2026: `JustFishd`. Domain availability confirmed 22 November 2026; purchase is a founders task pending ABN — tech treats the domain as owned. Trademark registration deferred to post-pilot. Do not rename here.

## 1.2 Roles and access

- **Buyer:** any signed-in person or business account. Do not ask why they buy. The collection code may be presented by a friend.
- **Seller:** one approved seller account with an owner user in v1. Use the same sign-in for buyer and seller access. Seller routes require approved seller membership and server-side checks.
- **Founder admin:** allow-listed founders only (no MFA in the pilot — D-08, 28 November 2026), with an audit record for every admin or money action.
- Buyer storefront, seller portal and founder admin have distinct route groups and navigation. Seller controls do not appear in the buyer experience.

## 1.3 Pilot flows

1. **Seller onboarding:** seller supplies business/boat details and required fishing/Safe Food evidence; founder checks the actual seller, vessel, fishery/species and accreditation; seller completes Stripe onboarding; founder approves or rejects. Stripe handles identity verification; JustFishd does not collect identity documents.
2. **Seller listing:** seller posts species, available quantity, price/kg, caught date and approximate time, seller-declared method, area/port, approved pickup point and window. Require one photo. Show profile and species content in 1.4.
3. **Buyer order:** signed-in buyer chooses quantity in 100 g steps; system reserves stock for 10 minutes; checkout shows item total, seller commission model and zero buyer service fee; buyer pays at checkout. Confirmation includes seller, order, pickup countdown and collection code.
4. **Prepare and collect:** seller may mark ready. At handover buyer checks species and weight against the order first. Seller scans QR or enters fallback code. Scan records acceptance and handover timestamp. A friend's collection code works; seller sees buyer first name and order summary.
5. **After collection:** order enters its 24-hour transfer hold. Buyer may report an issue. D-CW sets any later complaint cutoff; cases may open after transfer under L8.
6. **No-show:** seller reports only after pickup window plus 30 minutes and provides minimum evidence. Buyer is notified; wait 24 hours; founder reviews before refund or seller transfer.
7. **Seller earnings:** show awaiting collection, in 24-hour window, on hold, transferred or refunded, with expected timing. State that bank payout timing depends on Stripe.
8. **Catch alerts:** founders manually broadcast new catches during the pilot. Opt-in email alerts by pickup point are post-pilot and require V-ALERT first.

## 1.4 Seller profile, listing trust and content

| Record | Required fields and limits | Where shown |
|---|---|---|
| Seller profile | Display name, boat name, port, primary method (line/net/other); optional short bio. Vessel name, boat mark and seller ABN come from seller record. | Profile information on listing. Do not expose ABN publicly. |
| Catch/listing | Seller-declared caught date/approximate time, method for catch, port/area, vessel name/boat mark from verified seller record, species, available grams, price/kg, approved point/window, optional size note max 60 characters. | Listing, order confirmation and receipt. |
| Photo | Exactly one required photo; camera or gallery. Private bucket and short-lived signed URL/backend proxy. File type/size limits per V-PHOTO (decided 18 November 2026): JPEG/PNG/WebP up to 10 MB, server-side 1600 px resize, EXIF/GPS stripped. | Listing, confirmation and receipt. |
| Species guide | `handling_note` and `cooking_tip`, each max 280 characters; founders and fishers write them. | Listing and buyer information. |
| Receipt | Include seller ABN and name fisher as seller. Receipt/GST wording is subject to Q2. | Buyer receipt. |

## 1.5 Handover, cancellations, strikes and cases

### Handover

- Buyer instructions: compare species and weight with order before scan. If anything is wrong, do not accept; report an issue or contact the support contact.
- Seller checklist: show order summary; ask collector to check species/weight; scan only after the check; scan records acceptance, seller, scan actor and timestamp.
- VERIFY Q7(iv): lawyer confirms how fisher gives required product information at handover. Do not draft legal wording.

### Cancellations and strike review

- Record reason and timestamp for every seller cancellation and buyer no-show. Email buyer for every platform cancellation, including food-safety or dispute cancellation.
- D-LC (decided 28 November 2026, Zeyada): default — a seller may cancel free of charge up to 24 hours before the pickup window starts; after that, the late-cancellation penalty is A$10 per order. Founders set each seller’s cutoff (0–72 h) and penalty (A$0–A$50) for future orders; sellers see the policy read-only and ask a founder to adjust it (F-1, 6 December 2026). Penalties are recorded from Stage B; money moves once payouts exist (Stage D). The buyer's refund on a seller cancellation stays mandatory (L8) — the penalty is platform↔seller and never touches it.
- A-STRIKE is provisional: founders review after two seller-caused cancellations/no-shows or two buyer no-shows. Confirm threshold; owner All; due Stage E. Founder may pause after review. Do not automatically suspend at two events.
- Minimum no-show evidence: seller report, system timestamp, pickup point, optional photo and short statement. Require nothing more in v1.

### Complaints, transfer hold and refunds

- The transfer hold is fixed at 24 hours after collection. For a missed pickup, the 24-hour buyer response wait starts when seller reports it. Open cases block pending transfer.
- D-CW separately sets how long after collection a buyer may first complain; owner Abdel with Lawyer; due before first live sale. One comparable marketplace accepts refund requests up to 30 days after the pickup window (reference only, not the selected policy). Allow a case after transfer under L8.
- A-CASE-SLA: founders check review queue daily and target a decision within 24 hours after a case becomes reviewable; owner All; due Stage E.
- Seller cancellation, seller no-show or failure to supply: full refund, no seller transfer. Buyer no-show: seller present/ready for window plus 30 minutes, evidence recorded, buyer notified, wait 24 hours and founder review; pay 90% only if fulfilled and not resold, otherwise refund.
- Buyer may cancel within 5 minutes after payment only if not ready. No change-of-mind refund after ready.
- For unsafe or materially misdescribed fish, founder decides full or partial refund. D-PR defines partial-refund math; owner Abdel with Accountant; due Stage D. Proposal: seller bears refunded amount and commission recalculates at 10% of net amount kept.
- After transfer, refund buyer first. Record amount owed by seller, attempt transfer reversal and track recovery separately. Failure to recover must not block buyer refund.
- The 24-hour transfer hold and D-CW complaint cutoff are separate. A post-transfer case leaves order `transferred`; it creates a case and may lead to refund/recovery.

## 1.6 Terms inputs — VERIFY Q7; do not draft terms

Owner Abdel with Lawyer; due before first live sale. Verify against the actual flow:

1. JustFishd is an intermediary and not a party to the fish sale.
2. Order is an offer; fish sale is concluded between buyer and fisher at handover.
3. JustFishd collects payment as fisher's agent, and buyer payment discharges buyer's payment obligation.
4. Fisher provides required product information at handover.
5. Australian Consumer Law rights are not excluded.
6. Buyers agree to reserve only fish they intend to collect.
7. Strike, account review and suspension rules.
8. Friend may collect for buyer using order code.

Q7 is a list for legal verification, not drafted legal wording. Q1, Q2, Q4, Q5 and D-CW also feed the launch review.

## 1.7 Not in v1

| Excluded item | Boundary |
|---|---|
| Native apps and seller crew accounts | Use web portals and one approved seller owner. |
| Delivery, delivery-app dispatch and freight integration | Buyer collects at approved point. |
| Processing or prepared products | Whole raw/fresh fish only. |
| Ratings, reviews, chat and buyer-side swipe redemption | Seller-scanned QR/fallback code records handover. |
| Subscriptions or prepaid subscription shares | One-off orders. |
| Restaurant-specific workflow or buyer-purpose screening | Any buyer can use same flow. |
| SMS and push notifications | Pilot uses manual founder broadcast and transactional email/in-app messages. |
| Automated licence checks, ABN lookup or blockchain traceability | Founders manually check seller evidence. |

## 1.8 Post-pilot backlog

Trip announcements for planned trips/pre-orders or alerts; opt-in email alerts by pickup point after V-ALERT; price guidance from JustFishd's own recent sales by species; the weekly share with free follower notifications, then an opt-in auto-order upgrade — never a paid membership (revised 22 November 2026; design in TECH-DESIGN §§5.2/6.2; after D-MET); fisher-run delivery windows then an optional third-party delivery partner (TECH-DESIGN P1/P2); docket PDF and back-office reporting (TECH-DESIGN P3). Do not build these during pilot.

## 1.9 Considered and rejected for v1

| Option | Reason |
|---|---|
| Charge card at handover | Dock scan must not depend on capture call; revisit if refund fees become material. |
| Buyer-side swipe to redeem | Handover proof is seller-scanned QR/fallback after buyer checks species/weight. |
| Delivery through delivery apps | Pilot uses direct pickup. |
| Ratings and reviews | Not needed to complete pilot order/handover. |
| Blockchain traceability | Seller, catch and order records cover pilot needs. |
| Freight integration | No delivery/freight flow in v1. |
| Prepaid subscription shares | v1 uses one-off orders. Post-pilot: weekly share listings with free follower notifications first, opt-in auto-order later — no membership fee, ever (revised 22 November 2026). |

## 1.10 Seller paperwork for resale orders

For wholesale sales where the buyer is engaged in the business of reselling fisheries resources, Business Queensland says the seller must create a sales docket. It includes the buyer's name and Safe Food accreditation number, or the buyer's address if they are not accredited, and the seller keeps it for five years. The seller is responsible for the docket; JustFishd does not issue or certify it. V-DOCKET (verified 28 November 2026, evidence in VERIFY-LOG): the requirement applies only when the buyer is in the business of reselling fish and intends to resell (Fisheries (General) Regulation 2019 s 109) — pilot consumer sales need no docket. [Queensland wholesale sales dockets](https://www.business.qld.gov.au/industries/farms-fishing-forestry/fisheries/commercial/report/notices/sales-dockets).

Optional buyer profile fields: business name, ABN, Safe Food accreditation number and business address. Label them: "Optional: helps your fisher complete paperwork if you resell." Never require these fields or ask the buyer's purpose.

D-DOCKET (decided 28 November 2026, Zeyada): the seller CSV export is deferred out of the pilot — pilot orders never need dockets (V-DOCKET). Revisit before any B2B feature. When built, give a seller a CSV export only for that seller's own orders. Include order ID, sale date, species, form (whole), weight in kg, price, buyer name, any optional business fields supplied for that order, and the seller's own licence numbers from the seller record. Do not issue or certify a sales docket.

D-DOCKET decided 28 November 2026 (defer the CSV export; optional buyer fields stay). V-DOCKET verified 28 November 2026 (no docket for consumer sales; evidence in VERIFY-LOG). Optional-field collection and seller sharing remain on the Q5 privacy-policy review.

# Part 2: Engineering design

## 2.1 Architecture and locked stack

| Area | Choice | Constraint |
|---|---|---|
| Language | TypeScript strict on current Node.js LTS | Verify runtime support at Stage 0. |
| Monorepo | pnpm workspaces and Turborepo | Shared API contracts and money helpers. |
| Web | Next.js App Router, presentation only; Tailwind; TanStack Query | Buyer, seller and founder route groups; no database access from web. |
| API | Separate TypeScript Fastify API; Zod schemas; REST `/v1`; generated OpenAPI | Routes handle HTTP only. |
| Data | Railway Postgres; Drizzle ORM; forward-only SQL migrations | Enable PITR; restore before live money. |
| Jobs | Separate TypeScript worker; pg-boss in Postgres | No separate queue database. |
| Auth | Clerk, email one-time code and Google sign-in | Founder allow-list (no MFA in the pilot — D-08, free Hobby plan); audited admin actions. V-CLERK current price/features, owner Zeyada, due Stage 0. [Clerk pricing](https://clerk.com/pricing). |
| Payments | Stripe Connect Express, separate charges and transfers | Test mode first; no real payment code before Stage D. Q1 verifies model; Q3 verifies current fees. [Stripe charge types](https://docs.stripe.com/connect/charges). |
| Files | Private Railway Bucket | Short-lived signed URLs/backend proxy; seller-document originals in OneDrive `02_Supply_and_Fishers`; do not store identity documents. |
| Hosting | Railway Singapore region | Treat data as offshore; privacy policy covers this with Clerk and Stripe (Q5). |
| CI | GitHub, protected `main`, pull requests and required checks | Do not commit directly to main. |
| Email | Transactional email provider selected by Zeyada | Complete V-EMAIL before purchase. V-ALERT covers later marketing-email consent/unsubscribe. |

Changing a locked stack choice requires an ADR and Zeyada's approval. Do not reuse outdated Clerk prices. Record current plan, MFA and cost in Stage 0 evidence.

## 2.2 Environments and system overview

- **Local:** Docker Compose Postgres; in-memory fake payment adapter through Stage C. Stripe test mode begins in Stage D.
- **Staging:** Railway Singapore, separate database/bucket; Stripe test mode only after Stage D; no live customer data.
- **Production:** Railway Singapore, tagged release and founder approval; live payments only after Stage F gate.
- Browser uses Next.js, which calls the Fastify API. API and worker use Postgres through Drizzle. Worker handles reservation expiry, notification outbox, document expiry, settlement and reconciliation.
- Stripe webhooks enter the API, are signature checked and persisted, then handled asynchronously. Stripe calls sit behind an interface so Stage C can use the in-memory fake.
- Secrets stay in Railway/GitHub secret stores. Commit `.env.example`, never `.env`. Validate environment settings at startup and fail closed.

## 2.3 Repository layout and layering

- `apps/web`: Next.js buyer, seller and founder portals.
- `apps/api`: Fastify routes, modules, services, repositories, domain and migrations.
- `apps/worker`: background jobs using shared domain/services.
- `packages/contracts`: Zod schemas, status enums, error codes and API types.
- `packages/config`: TypeScript, lint and formatting configuration.
- `docs`: this roadmap, ADRs, data model, transition tests, test plan, runbook and stage-gate evidence.
- Root `AGENTS.md`: self-contained IDE-agent rules in section 2.14.

Layer rules:

- **Routes:** parse/validate HTTP input, authenticate, call service, shape response. No business logic.
- **Services:** business rules, authorization and transaction boundaries.
- **Repositories:** only layer that accesses the database.
- **Domain:** pure pricing, eligibility, stock, time-window and status-transition functions. No I/O.
- **External adapters:** Clerk, Stripe, storage and email are behind interfaces. Stage C's in-memory fake is for payments; database integration uses real Postgres.
- Modules import each other through public index files only; lint enforces boundaries.

## 2.4 Engineering standards

Apply every rule to every task. Copy these rules into root `AGENTS.md` in Stage 0.

### 2.4.1 Code

- TypeScript strict with `noUncheckedIndexedAccess`. ESLint forbids `any`, unused variables, floating promises and `console`. A non-null assertion needs a comment.
- Throw typed `AppError` with stable error code. No empty `catch`. No `catch` that logs and continues unless a comment explains why.
- No TODO without issue number. No commented-out code. No placeholder data or mock responses outside tests.
- Use domain words in section 2.5. One concept, one name.
- One responsibility per function; no file over about 300 lines without a PR reason.

### 2.4.2 Money, time and units

- Money is integer cents in database, API and Stripe calls. Never use floating point. Weight is integer grams.
- Item total = price/kg in cents × grams ÷ 1000, rounded half up to cent. Commission = item total × commission basis points ÷ 10,000, rounded half up. Buyer fee is zero. Compute once at order creation, snapshot on order and never recompute.
- Store timestamps as `timestamptz` UTC. Use `Australia/Brisbane` for business rules/display.
- D-PR is the remaining partial-refund allocation decision; do not invent its formula in code.

### 2.4.3 Database

- Migrations are forward-only SQL. Never edit an applied migration.
- Every table has UUID primary key, `created_at`, `updated_at`; index every foreign key.
- Enforce invariants with CHECK, UNIQUE, NOT NULL and foreign-key constraints, not only application code.
- Financial tables (orders, payments, transfers, refunds) never cascade-delete or hard-delete.
- Multi-step change happens in one transaction owned by one service.
- Stock changes use one conditional UPDATE, never read-then-write.
- Application connects with a non-superuser database role.

### 2.4.4 API

- Application endpoints under `/v1`. Deny by default: every route requires authentication unless explicitly public.
- Zod validates every request; reject unknown fields; test response schemas.
- One error envelope: `code`, `message`, `requestId`, `details`. Never leak stack traces.
- Cursor pagination with enforced maximum page size for lists.
- `POST /v1/orders` requires `Idempotency-Key`.
- Rate-limit sign-in-adjacent, upload, scan and order routes. CORS uses an allow-list, never a wildcard.
- Expose UUIDs, never sequential IDs.

### 2.4.5 Security baseline

- Verify Stripe webhook signatures on raw request body.
- Seller documents: PDF/JPG/PNG, max 10 MB, sniff content type, private bucket, short-lived signed URLs and random object keys. Listing photo limits per V-PHOTO (decided 18 November 2026).
- Minimise personal data. Redact emails, phone numbers, order tokens and secrets in logs. Card data never touches JustFishd servers; use Stripe-hosted/Stripe.js collection.
- Secret scanning in CI and as pre-commit hook.
- Web security headers. Founder admin routes require the allow-listed account and are audited; MFA is deferred for the pilot (D-08).
- Dependency audit in CI; fail on high severity.
- Railway Postgres PITR enabled and restore tested before live money.
- Keep original seller documents in restricted OneDrive folder. Never store identity documents; Stripe handles identity.

### 2.4.6 Testing

- Integration tests use real Postgres, not a mocked database. Stage C's payment adapter is the explicit provider-behavior fake.
- Table-driven tests cover every allowed and forbidden order transition.
- Money properties: commission/seller share non-negative; seller share plus commission equals item total; zero buyer fee keeps order total equal to item total; partial refund follows D-PR once decided.
- Parallel orders for last stock never oversell.
- Duplicate, out-of-order and replayed webhooks cause no duplicate effects.
- Test each endpoint against roles/ownership, including another seller's or buyer's data.
- Do not change a test merely to make code pass unless behavior change is explained. Reject tests that only assert a mock call.
- Engineering coverage floors from source: domain 90%, services 80%. These are test coverage targets, not transaction percentages.

### 2.4.7 Git and CI

- Trunk-based. One task per branch (`stage-N/task-id`) and pull request of about 400 changed lines maximum, excluding lockfiles, migrations and generated files. Use Conventional Commits.
- Required pre-merge checks: frozen-lockfile install, typecheck, lint, unit/integration tests, build, migrations on empty database, dependency audit and secret scan.
- Protect `main`; no direct commits. Zeyada reviews each PR with section 2.13.

### 2.4.8 Dependencies

- Stage 1 sets dependency allow-list. A new package needs a PR note with why needed, evidence it exists on npm, last release date, licence, exact pinned version and why existing packages cannot do it. Avoid versions released in the last 14 days.
- Read installed version types/docs. Do not code from memory of an older API.

### 2.4.9 Definition of done

- Acceptance criteria pass with evidence. Typecheck, lint and tests pass locally and in CI. New behavior includes failure-path tests. Review migrations. Update this roadmap, data model, transition tests or ADR. No new warnings/debug code. PR lists deviations and open questions.

## 2.5 Data model

Use snake_case, UUID primary keys, `created_at` and `updated_at`. Mirror enums in `packages/contracts`. Do not collect extra personal data without an owned task.

| Table | Required fields and rules |
|---|---|
| `users` | `auth_subject` unique, email, display name, status active/paused. Clerk manages identity. Buyer access is default; seller membership/admin allow-list grant extra access. |
| `seller_accounts` | ABN, legal/trading name, display name, boat name, port, primary method line/net/other, optional short bio, status draft/pending/approved/rejected/paused, Stripe account id, payout-enabled state, approved time/by. No identity documents. |
| `buyer_profiles` | User; optional business name, ABN, Safe Food accreditation number and business address. Fields are optional and shared only with the seller for that buyer's order. |
| `seller_members` | User and seller account; one owner user in v1. |
| `vessels` | Seller account, vessel name, boat mark, primary commercial fishing licence and permitted fishery/species symbols. Keep licence holder distinct from seller entity where needed. |
| `seller_documents` | Seller/vessel, kind (fishing authority, fisher licence, Safe Food accreditation, pickup permission), private storage key, MIME, size, checksum, `valid_until`, uploader. Original in restricted OneDrive. |
| `species` | Common name, active, `handling_note` max 280 characters, `cooking_tip` max 280. |
| `pickup_points` | Name/address and status proposed/approved/inactive; `proposed_by_seller_account_id`; founder permission evidence. A point can be linked to multiple sellers. |
| `seller_pickup_points` | Seller account, pickup point, `permission_confirmed_at`, `confirmed_by`, `evidence_note`; unique seller/pickup-point pair. |
| `listings` | Seller, vessel, species, approved pickup point linked to that seller, status draft/published/closed/cancelled, total/available grams, minimum grams, price/kg cents, `caught_at` date/approx time, seller-declared method/port/area, optional `size_note` max 60, one required photo key, pickup start/end and displayed-content snapshot. Use signed private-file access. |
| `orders` | Buyer, listing, seller, `status` enum: `payment_pending`, `expired`, `paid`, `ready`, `collected`, `transfer_pending`, `transferred`, `cancelled`, `refunded`; grams, price/commission/total snapshots, reservation expiry, `cancel_reason`, `cancelled_at`, actor, no-show time/reason, handover acceptance time, collected time/by, issue-window end, `on_hold`, `hold_reason`, refunded cents, idempotency key unique per buyer. |
| `order_events` | Append-only status/cancellation/no-show/handover events with actor/account, reason, time, pickup point and optional photo/short statement. |
| `account_events` | Seller/buyer account, order, event type/reason/time and founder review outcome; derives provisional strike reviews without automatic suspension. |
| `payments` | Order, Stripe intent/charge ids, amount cents, method card/apple_pay/google_pay, status, failure code. One successful payment/order. Card details never enter JustFishd servers. |
| `transfers` | Order, Stripe transfer id, seller amount cents, status, amount reversed. One successful transfer/order. |
| `refunds` | Order, Stripe refund id, amount, reason, initiator, status; track partial amount and any post-transfer seller recovery. |
| `cases` | Order, type `buyer_issue`, `seller_no_show`, `buyer_no_show`, `stripe_dispute`; open/resolved; timestamps/evidence/resolution/reviewer. Post-transfer cases allowed. Case is not an order status. |
| `stripe_events` | Unique event id, type, received/processed time, status, error. |
| `notification_outbox` | Recipient, transactional template, payload, unique dedupe key, status, attempts, retry time. Pilot catch broadcast is manual. |
| `platform_settings` | Effective-dated commission (1000 bps), buyer fee (0), reservation minutes (10), grace minutes (30), scan window, order kill switch, GST registration status/effective date. Audited admin changes. |
| `audit_log` | Append-only actor/role, action, entity, before/after, request ID, IP/time. App role cannot update/delete. Record every transition, admin/money action and scan attempt. |

Invariants: available grams never negative or above total; active orders/reservations reconcile to total stock; one successful payment and transfer/order; only approved sellers with current required documents, enabled payouts and permitted pickup can publish; a listing pickup point must be approved and linked to that seller; each seller may be linked to a shared approved point; every status/admin/money action audited; no cross-buyer/seller data exposure; sellers see buyer details only for their own orders; cancellation/no-show event reasons and timestamps retained.

Pilot extensions per TECH-DESIGN §5: `orders.delivery_method`/`delivery_fee_cents`, `platform_settings.delivery_enabled` (delivery-ready per D-03). Defined now and built post-pilot: delivery tables (`delivery_zones`, `delivery_tasks`, P1/P2) and weekly-share tables (`seller_followers`, `listings.is_share`, `platform_settings.shares_enabled` first release; `subscriptions`, `subscription_cycles`, `buyer_payment_methods`, `orders.order_source`/`subscription_id` as the opt-in auto-order upgrade; TECH-DESIGN §5.2, after D-MET).

## 2.6 Order states, transitions and cases

Only one domain transition function writes `orders.status`. Reject illegal transitions. The complete order enum is:

`payment_pending`, `expired`, `paid`, `ready`, `collected`, `transfer_pending`, `transferred`, `cancelled`, `refunded`.

Cases are separate records of type `buyer_issue`, `seller_no_show`, `buyer_no_show` or `stripe_dispute`. An order also carries `on_hold` and `hold_reason`; do not use a case as an order status.

| ID | From → To | Trigger / actor | Guard | Effects, audit and failure behavior |
|---|---|---|---|---|
| T1 | none → `payment_pending` | Buyer starts checkout | Listing published; window not ended; quantity at least listing minimum and in 100 g steps; ordering not paused. | Atomically reserve stock for 10 minutes; snapshot price/commission/totals. Audit creation. Sold-out race rejects without payment/order. |
| T2 | `payment_pending` → `paid` | Verified Stripe success event; fake payment adapter in Stage C | Amount, currency and order ID match. | Mark paid once; email buyer/seller; expose QR. Audit payment. Mismatch quarantined for founder review; client cannot mark paid. |
| T3 | `payment_pending` → `expired` | Expiry job | 10 minutes elapsed and unpaid. | Release stock; cancel/expire intent when present. Audit expiry. Retry is idempotent. |
| T3a | `expired` → `paid` or `refunded` | Late verified success event; system | Payment valid. | Re-reserve atomically if stock remains, then paid. If not, refund in full, mark refunded and email buyer. Failed refund remains visible to founders; do not claim success. |
| T4 | `paid` → `ready` | Seller marks ready (optional) | Seller belongs to order; order paid; before cancellation/collection. | Set timestamp, email buyer and audit. Repeated request is idempotent. |
| T5 | `paid` or `ready` → `collected` | Seller scans QR or enters fallback code | Seller matches order; valid code; from 15 minutes before window start to end plus 30 minutes. | Scan from paid implicitly records ready. Buyer checks species/weight before scan. Record acceptance, seller, scan actor and time; start 24-hour issue window. Audit success/failure. Invalid/out-of-window code rejected; no-show may be reported after grace. |
| T6a | `paid` or `ready` → `cancelled` | Buyer, seller or founder | Buyer: within 5 minutes after payment and not ready. Seller/admin: record reason; platform safety/dispute cancellation may occur at any time. | Record `cancel_reason`, timestamp and actor. Email buyer on every platform cancellation. Return stock only if listing remains published and window not ended. Audit. No seller penalty before D-LC. |
| T6b | `cancelled` → `refunded` | Verified refund success; fake provider in Stage C | Refund matches decision. | Record refund and notify buyer. If refund fails, retain cancelled state, alert founder/reconcile; do not report refunded. |
| T7 | `collected` → `transfer_pending` | Scheduler or founder resolves hold in seller's favor | 24-hour transfer hold ended and no hold remains. | Queue transfer from snapshot amounts under D-PR; audit reason/actor. Unavailable Stripe funds keep pending and alert/retry. |
| T8 | `transfer_pending` → `transferred` | Verified Stripe transfer success | Order/amount match and no unresolved hold. | Persist transfer ID/time, notify seller and audit. Unknown/failing result is reconciled before retry; no duplicate transfer. |
| T9 | Status remains `paid`/`ready`; set `on_hold` | Seller reports buyer no-show after window + 30 minutes | Seller attended, fish ready, reason/time and minimum evidence recorded. | Notify buyer, wait 24 hours, founder decides: if the seller qualifies for payment, route to T16; otherwise refund. Audit report/notice/decision. No automatic forfeiture/payment. |
| T10 | `paid` or `ready`; seller-no-show case and hold | Buyer reports seller no-show/failure after window + 30 minutes; founder resolves | Report after grace and case recorded. | Keep the current order state while the refund is processing. A full refund follows T13 and changes status only after verified refund success. No seller transfer. Email buyer for platform cancellation. Audit evidence/reason/decision. Failed refund stays in queue. |
| T11 | `collected`, `transfer_pending` or `transferred`; open `buyer_issue` case | Buyer reports issue during first 24 hours or later within D-CW | D-CW defines later complaint cutoff. | During hold, set `on_hold` and block transfer. For a full refund before transfer, follow T14; for a pre-transfer partial refund, follow T15. After transfer, retain `transferred` and use T12. Audit report/resolution. |
| T12 | `transferred` → `refunded` for full refund; partial refund leaves `transferred` | Founder resolves post-transfer case | Refund decision recorded; D-PR controls partial math. | Refund buyer first; attempt transfer reversal; record seller debt/recovery separately. Audit actions. Refund failure alerts founder and leaves case unresolved. |
| T13 | `paid` or `ready` → `refunded` | Founder resolves seller no-show, failure to supply or quality case with full refund | A verified refund-success event matches the order and amount. | Create refund idempotently; keep `paid`/`ready` while pending or failed; change status only on verified success. Audit decision and event; notify buyer. No transfer. |
| T14 | `collected` or `transfer_pending` → `refunded` | Founder resolves a case with full refund | A verified refund-success event matches the order and amount. | Create refund idempotently; keep the existing status while pending or failed; change status only on verified success. Audit decision and event; notify buyer. |
| T15 | `collected` or `transfer_pending` → same status | Founder resolves a case with partial refund before transfer | Partial-refund decision recorded under D-PR; verified partial refund success. | Record `refunded_cents`; seller amount follows D-PR; preserve order status. Keep transfer held until case resolution. Audit decision and refund event. |
| T16 | `paid` or `ready` → `transfer_pending` | Founder rules for the seller after a buyer no-show (T9) | Seller report, evidence and 24-hour wait are complete; fish was ready and not resold; no other hold. | Queue the seller's 90% share under D-PR; audit the decision and actor. |

`stripe_dispute` opens a case and holds any pending transfer. After transfer, retain order status and use T12 for refund/recovery. Case status never enters the order enum.

### Required transition tests

Create one table-driven test for every allowed T1-T16 transition, T3a outcomes, and every forbidden source/target pair. Include actor, guard, side effect, audit, retry and failure result. Test T13/T14 status changes only after verified refund success, T15 status preservation/refunded-cent allocation, and T16 eligibility, 90% D-PR queueing, audit, and rejection when the seller report, evidence, 24-hour wait, ready/not-resold condition or no-other-hold guard is unmet. Test all nine states as fixtures, persisted enum values and UI mappings: `payment_pending`, `expired`, `paid`, `ready`, `collected`, `transfer_pending`, `transferred`, `cancelled`, `refunded`. Test that case records never become order states and that a post-transfer case keeps status `transferred` unless full refund changes it to `refunded`.

### Buyer status screen

| Stored state | Buyer display |
|---|---|
| `payment_pending` | Payment processing |
| `expired` | Reservation expired |
| `paid` | Paid |
| `ready` | Seller preparing / ready |
| `collected` | Collected — issue window |
| `transfer_pending` | Complete — seller transfer pending |
| `transferred` | Complete |
| `cancelled` | Cancelled |
| `refunded` | Refunded |

Refund-path display: for T13/T14, show the current stored status and "refund processing" until Stripe confirms success, then show Refunded. For T15, keep the stored order state and show the partial amount returned. These are display details, not additional order states.

Also show pickup countdown. Seller earnings display: awaiting collection, in 24-hour window, on hold, transferred or refunded; show expected timing and state that bank payout timing depends on Stripe.

## 2.7 Stock, payment, collection and refund controls

- Reserve stock in one DB transaction with conditional UPDATE: published listing, window not ended, available grams at least quantity. Insert order and 10-minute expiry in same transaction.
- Expiry returns stock with a guard against exceeding total. Refund after collection does not return stock. Seller cannot reduce total below sold/reserved quantity.
- Store seller-set minimum. 500 g is a proposal; A-ORDER-MIN asks founders to confirm it at Stage C. Do not hard-code another minimum.
- Stage D: create Express account through hosted onboarding; update payout-enabled state from verified Stripe events. Seller cannot publish until approved and payouts are enabled.
- Stage D order creation computes totals on server, snapshots price/commission and creates payment on platform with order ID and idempotency key. Use Stripe payment UI for cards, Apple Pay and Google Pay; card details never touch JustFishd servers. Verified webhook, not browser, marks paid. V-WALLET checks Apple Pay domain registration and Google Pay eligibility for Australian accounts before integration.
- Transfer only after hold and cases resolve and Stripe funds are available. Bank payout timing is separate.
- Refund uses Stripe idempotency. After transfer, attempt reversal and separately track any unrecovered amount. Stripe dispute opens case and blocks any pending transfer.
- Exact charge type allocates fee/refund/dispute responsibility. [Stripe Connect charge guide](https://docs.stripe.com/connect/charges); Q1 verifies legal/Stripe-terms suitability and Q3 verifies current Australian costs. Do not state a fee amount until Q3. [Stripe web wallet/domain requirements](https://docs.stripe.com/elements/express-checkout-element); [Apple Pay web setup](https://docs.stripe.com/apple-pay.md?platform=web); [Stripe Google Pay support](https://stripe.com/payment-method/google-pay).

### Collection code design

- Derive the QR token as HMAC-SHA256 of the order ID using the dedicated `PICKUP_TOKEN_SECRET`; URL-safe encode it. Do not store the token. QR content is the path `/c/<token>`.
- Derive an eight-character fallback code from the same HMAC using an unambiguous alphabet. Show it only to the signed-in buyer who owns the order; the buyer may share it with a friend. Do not store the code. It contains no personal data.
- The scan endpoint requires authenticated membership in the order's seller account. Accept a code only inside T5's time window. Log every attempt, including failures. On a valid scan, return species, kilograms and buyer first name for seller confirmation; only seller confirmation records collection.
- Limit failed manual fallback-code entries to five per seller account in ten minutes, then lock only manual fallback-code entry for that seller for ten minutes. QR scans are never locked out. No offline scanning in v1.
- Test valid QR scan and valid fallback code; wrong manual fallback code; five failed manual fallback entries in ten minutes lock only further manual fallback entry for ten minutes; QR scans remain available during lockout; out-of-window code, double scan and wrong seller.

A-CODE-LOOKUP: because fallback codes are not stored, find the order by checking eligible orders for the authenticated seller against the derived code using constant-time comparison; owner Zeyada; due Stage C.

### Webhooks

- Verify signature on raw body; reject invalid signatures.
- Insert unique event ID before acknowledging; acknowledge duplicate and ignore it.
- Respond 2xx quickly and process asynchronously. Events can arrive out of order; re-fetch Stripe state when needed.
- Use idempotency for payment, refund, reversal and transfer. Unknown events are logged but cannot change order state.

## 2.8 Jobs

| Job | Schedule | Safety rule |
|---|---|---|
| `expire_reservations` | Every minute and delayed per order | Conditional status change; safe to repeat. |
| `close_listings` | Every minute | Close sold-out, expired-window or seller/admin-closed listings. |
| `settle_orders` | After hold/resolution; sweep every 5 minutes | Eligible orders only; one transfer/order; idempotent. |
| `send_notifications` | Continuous | Transactional outbox; dedupe and retry. |
| `document_expiry` | Daily | Alert 30 days before `valid_until`; block new listings after expiry. |
| `reconcile_stripe` | Daily | Read-only compare; alert mismatch/unresolved refund/transfer. |
| `case_queue_reminder` | Daily | Remind founders; A-CASE-SLA is not auto-resolution. |
| `stale_paid_orders` | Daily | Find orders still `paid`/`ready` after pickup end plus 30 minutes, with no scan and no case; alert founders daily. Never auto-refund. D-STALE confirms wait/outcome; proposed review point is 72 hours after pickup end plus grace, default full refund. |
| `gst_threshold_reminder` | Monthly | Remind company contact to review turnover/effective date; never auto-register or toggle GST. |

Every job is idempotent, retries with backoff and alerts on exhausted retries.

## 2.9 Failure matrix

| Failure | Required behavior |
|---|---|
| Payment succeeds after reservation expiry | Re-reserve if stock remains; otherwise refund in full, mark refunded and email buyer. |
| Duplicate/out-of-order webhook | Ignore duplicate, re-fetch state and apply no duplicate effect. |
| Webhook endpoint unavailable | Stripe retries; reconciliation catches gap. |
| Worker fails during settlement | Retry safely; never create second transfer. |
| Seller payout disabled | Keep `transfer_pending`, alert and retry after eligibility. |
| Seller scans twice | Return already-collected result; no duplicate acceptance/transfer. |
| Species/weight differs at handover | Do not scan; buyer may report issue. Founder decides refund. |
| Buyer no-show without seller evidence | Hold order; no transfer before founder decision. |
| Buyer issue after transfer | Keep `transferred`; open case; refund if approved; track seller recovery. |
| Stripe refund fails | Keep failed refund visible; do not mark refunded. |
| Transfer reversal cannot recover funds | Refund buyer promptly; track seller shortfall separately. |
| Seller document expires | Block new listings; 30-day alert was sent. |
| Last stock ordered concurrently | Exactly one reserve succeeds; other gets sold-out response. |
| Auth unavailable | Fail closed; protect seller/admin data. |
| Stripe outage or unsafe catch | Founder kill switch pauses orders; email buyers for platform cancellation. |
| Stale paid/ready order | Alert founders daily after pickup end plus 30 minutes if no collection scan or case. Do not auto-refund. Retry alert job safely; D-STALE controls the review wait and outcome. |
| Restore required | Restore PITR and save evidence before live-money gate. |

## 2.10 API surface

Document auth, role, schema and errors in OpenAPI. Keep endpoints limited to v1.

| Area | Endpoints (initial) | Access |
|---|---|---|
| Health | `GET /healthz`, `GET /readyz` | Public; ready checks DB. |
| Catalogue | `GET /v1/species`, `/v1/pickup-points`, `/v1/listings`, `/v1/listings/{id}` | Public listing data only. |
| Buyer | `POST /v1/orders`, `GET /v1/orders`, `GET /v1/orders/{id}`, `POST /v1/orders/{id}/cases`, `POST /v1/orders/{id}/cancel` | Authenticated owner of order. |
| Seller | Profile/document submission; pickup-point proposal and linked-point view; listing create/edit/publish/close/cancel; seller orders and own-order CSV export (pilot-deferred — D-DOCKET); ready, scan/fallback, seller-cancel and no-show actions. | Approved seller owner; only own orders and linked pickup points. |
| Founder admin | Seller review/approve/pause; record pickup permission evidence and approve/inactivate points or seller links; order/case queue; refund/resolution; manual broadcast; kill switch; reconcile/export. | Founder allow-list (no MFA in the pilot — D-08); audit each. |
| Pickup points | `POST /v1/seller/pickup-point-proposals`; `GET /v1/seller/pickup-points`; founder `POST /v1/admin/pickup-points/{id}/approve` and seller-link management. | Seller proposes; founders record permission and approve; audit each action. |
| Stripe webhook | `POST /webhooks/stripe` | Signature verified; idempotent processing. |


## 2.11 Answers needed and decisions

Do not treat an open item as settled. Record the answer and evidence in the tracker before its due gate.

| ID | Question or decision | Owner | Due |
|---|---|---|---|
| Q1 | Does holding buyer funds for at least 24 hours before transfer to sellers using Stripe Connect separate charges and transfers raise a financial-services-law issue or breach Stripe Connect terms for this model? | Abdel (Lawyer) | Before Stage D coding (pulled forward 28 November 2026) |
| Q2 | Under the marketplace/agent model, is JustFishd turnover for GST purposes only its commission rather than gross fish sales? Confirm what each receipt must say and who issues it. | Abdel (Accountant and partner) | Before first live sale |
| Q3 | Calculate margin at A$30, A$60 and A$150 orders using current Stripe Australia per-transaction and Connect fees, refund-fee treatment, payout timing and GST on commission after registration. | Zeyada | Before Stage D coding (pulled forward 28 November 2026) |
| Q4 | Confirm suitable product and public liability insurance and required cover for the pilot. | Abdel | Before first live sale |
| Q5 | Prepare privacy policy coverage for offshore Railway hosting, Stripe and Clerk, including optional buyer business details and sharing those details only with the seller for that buyer's order. | Abdel | Before first live sale |
| Q6 | Name: JustFishd (D-01). Domain availability confirmed (Zeyada, 22 November 2026); purchase is a founders task pending ABN — tech treats the domain as owned. Trademark: search before any trademark spend; registration deferred to post-pilot unless a live conflict is found. | Founders | Purchase before go-live |
| Q7 | Lawyer verifies the eight terms inputs in Part 1 §1.6 against actual checkout and handover. Do not draft terms in this roadmap. | Abdel, Lawyer | Before first live sale |
| Q8 | Confirm Stripe Connect platform profile requirements and current review time; start profile setup early. | Abdel, Zeyada | Stage 0; review time before Stage D |
| V-CLERK | Verified 25 November 2026 (evidence in `docs/VERIFY-LOG.md`, from clerk.com/pricing): free Hobby plan = 50,000 retained users, production-ready, email codes + Google sign-in; MFA requires Pro (US$20/mo annual, US$25 monthly). D-08 (28 November 2026): no founder MFA in the pilot — allow-list only, free Hobby plan. Remaining: Zeyada opens the Clerk account. | Zeyada | Done — evidence recorded; account opening remains |
| V-PHOTO | Decided 18 November 2026 (Zeyada delegated to AI; values confirmed): accept JPEG/PNG/WebP, max 10 MB upload; server-side resize to 1600 px longest edge, JPEG quality 80, EXIF/GPS stripped; reject HEIC and images under 400 px longest edge; private bucket, random keys, signed URLs 15-minute TTL, `Cache-Control: private, max-age=300`. | Zeyada | Done — implemented Stage B |
| V-ALERT | Verify consent, unsubscribe and data-retention rules before building opt-in email alerts. | Abdel | Before post-pilot alert feature |
| V-HANDLING | Verify buyer-facing handling advice (keep chilled, collect within the window) before wording is published. | Abdel | Stage C |
| V-RAILWAY | Verified 18 November 2026 (evidence in `docs/VERIFY-LOG.md`): Singapore region available (`asia-southeast1-eqsg3a`); Railway Buckets are private with credential-based access; Postgres PITR is one-click with a ~4-week restore window, no separate PITR fee (bucket storage + upload egress only), restore creates a sibling service and cutover is manual; keep the Postgres image on a major tag, not a minor pin. | Zeyada | Done — Stage 0 evidence recorded |
| V-RUNTIME | Verified 25 November 2026 (evidence in `docs/VERIFY-LOG.md`): Node 26 ("Lithium") is Active LTS since 28 October 2026; Node 24 is Maintenance LTS; annual release cadence from Node 27. Decision: target Node 26 in CI/Railway, allow ≥24 locally. Zeyada upgrades local Node to 26 when convenient. | AI (Qoder), verified; local upgrade = Zeyada | Done — evidence recorded; local upgrade optional |
| V-FISHER | Verified 28 November 2026 (evidence in `docs/VERIFY-LOG.md`): each seller must hold a primary commercial fishing licence with relevant symbols, a commercial fisher licence, and an active Safe Food seafood accreditation — Wild Animal Harvester for whole/green seafood, Commercial Fishing Vessel (Producer) if they process onboard. | Tamer | Done — evidence recorded; workbook data fill ongoing |
| V-EMAIL | Verify current transactional-email provider price before purchase. | Zeyada | Before purchase / Stage C emails |
| V-WALLET | Verify current Stripe Apple Pay domain-registration requirements and Google Pay eligibility for an Australian account. | Zeyada | Stage D |
| V-DOCKET | Verified 28 November 2026 (evidence in `docs/VERIFY-LOG.md`): sales dockets apply only when the buyer is in the business of reselling fish and intends to resell (Fisheries (General) Regulation 2019 s 109); pilot consumer sales need no docket. | Tamer | Done — evidence recorded |
| D-DOCKET | Decided 28 November 2026 (Zeyada): defer the seller CSV docket export out of the pilot; optional buyer business fields stay (labels per §1.10). Revisit before any B2B feature. | Abdel, Tamer | Decided |
| D-STALE | Decide stale paid/ready review wait and default outcome. Proposal only: review at 72 hours after pickup end plus 30-minute grace; default full refund. Do not hard-code before decision. | All | Stage D |
| D-LC | Decided 28 November 2026 (Zeyada): default free cancellation until 24 hours before the pickup window starts, then A$10 per order; per-seller override (cutoff 0–72 h, penalty A$0–A$50) for future orders, founder-reviewable. Recorded from Stage B; money moves with payouts (Stage D); buyer refund stays mandatory (L8). | Tamer, Abdel | Decided |
| D-CW | Set the last time after collection a buyer may open a complaint. Design cases to open after transfer; L8 still requires prompt buyer refund and separate recovery tracking. | Abdel, Lawyer | Before first live sale |
| D-PR | Set partial-refund allocation. Proposal: seller bears refunded amount; commission recalculates at 10% of the net amount kept. | Abdel, Accountant | Stage D |
| D-MET | Set pilot targets for sell-through rate, time to sell out, buyer no-show rate, seller cancellation rate, cases per 100 orders, repeat buyers and fisher satisfaction. | All | Stage E |
| A-STRIKE | Provisional review threshold: founder reviews seller after two seller-caused cancellations/no-shows and buyer after two buyer no-shows; founders may pause account. No automatic penalty. | All | Stage E |
| A-CASE-SLA | Provisional operations target: review queue checked daily; decide within 24 hours after a case becomes reviewable. | All | Stage E |
| A-ORDER-MIN | Use a seller-set listing minimum; confirm pilot default before implementation. 500 g is a proposal, not locked. | All | Stage C |

## 2.12 Build stages and gates

Build in order. A stage cannot pass without its named evidence. No real payment-provider code before Stage D. Stage C uses the in-memory fake payment service. Items required before live mode remain gates even if test mode works.

### Stage 0 — Decisions and skeleton

Tasks: **T0.1** record locked decisions and open IDs; **T0.2** verify current Clerk plan/MFA price and Stripe Connect profile review time; **T0.3** create pnpm workspace, protected GitHub repository and root `AGENTS.md`; **T0.4** create ADR template, CI placeholders and local environment notes.

Acceptance: stack matches L10; no application feature/payment integration; secrets are absent; each open item has owner and due stage.

Gate evidence: checked-in `AGENTS.md`, ADR template, current vendor evidence for V-CLERK and Q8, protected-main settings. Q8 review time may remain open with an owner and date; do not delay skeleton.

### Stage 1 — Foundation

Tasks: **T1.1** add strict TypeScript, lint, formatting and CI checks; **T1.2** add local Postgres and Railway staging configuration; **T1.3** add Fastify health/readiness and Next.js shell; **T1.4** add contracts, typed errors, request IDs, logging redaction and migration framework; **T1.5** add worker and pg-boss connection without business jobs.

Acceptance: clean install, typecheck, lint, build and empty-database migration pass; health endpoint works; logs redact secrets and personal data.

Gate evidence: green CI run, migration output and staging/local environment configuration reviewed by Zeyada.

### Stage A — Access

Tasks: **TA.1** integrate Clerk email one-time code and Google sign-in; **TA.2** implement buyer default, seller membership and founder allow-list; **TA.3** protect seller/admin route groups and API authorization; **TA.4** audit admin access (founder MFA deferred for the pilot — D-08).

Acceptance: buyer cannot access another user's data; buyer sees no seller/admin navigation; unapproved seller and non-allow-listed founder are denied; roles are enforced by API, not just UI.

Gate evidence: role/ownership test results and approved founder access list. Paid Clerk plan is required before live money, not for local prototype.

### Stage B — Sellers, pickup points and listings

Tasks: **TB.1** implement seller, vessel and document records with `valid_until`; **TB.2** founder evidence review and seller approval/pause; **TB.3** let sellers propose pickup points, then have founders record permission evidence and approve points; link each seller to approved points, allowing two sellers to share one point; **TB.4** implement listing/species/profile data and required photo upload; **TB.5** enforce expiry alerts, current documents, permitted species and seller-linked approved pickup point; **TB.6** record cancellation reason/time and the late-cancellation penalty amount per the decided D-LC policy (default 24 h cutoff / A$10, per-seller override for future orders); **TB.7** implement private photo API route, cache headers and short-lived signed access; compress/resize uploads within V-PHOTO limits; **A-08** (audit-derived) seller sign-up application: any signed-in user creates a draft application (draft→pending on submit, rejected→pending on resubmit, founder approves/rejects), draft applicants can attach evidence documents before approval.

Prerequisites (decided 28 November 2026): V-FISHER, V-DOCKET, D-DOCKET and D-LC are closed before Stage B coding starts. Stage B introduces the shared `packages/domain` package (D-10).

Acceptance: only approved sellers with current required evidence and an approved pickup point linked to that seller can publish; multiple sellers may share a point. One required private photo is served through the photo API with cache headers and short-lived signed access; upload compression/resizing obeys V-PHOTO limits. Listing shows catch date/time, method, area, vessel, boat mark, seller profile, optional size note and species notes. A-08: a signed-in user can create, edit, submit and resubmit a seller application, with evidence documents attachable before approval; founders approve or reject through the TB.2 review. QLD licence/Safe Food requirements must be checked against current official guidance before approving each seller; this roadmap does not replace that check. [Business Queensland commercial fishing licence](https://www.business.qld.gov.au/industries/farms-fishing-forestry/fisheries/authorities/licences/primary-commercial-fishing); [Safe Food Queensland seafood scheme](https://www.safefood.qld.gov.au/food-business/want-sell-supply/seafood-scheme/).

Gate evidence: founder-reviewed seller file, seller-proposed pickup point with permission evidence, shared-point test, expiry test and photo API/cache/access test. D-LC decided (default 24 h cutoff, A$10 penalty, per-seller override).

### Stage C — Ordering and collection (fake payments only)

Tasks: **TC.1** implement stock reservation, order snapshots, minimum and 10-minute expiry; **TC.2** implement exact order states, case records and transition/audit table tests; **TC.3** build buyer checkout against in-memory fake payment service; **TC.4** build status screen, pickup countdown and confirmation email; **TC.5** implement seller ready, QR scan and fallback code; **TC.6** implement handover species/weight check before scan; **TC.7** build refund/case founder queue; **TC.8** decide seller-set minimum/default (A-ORDER-MIN) and verify handling note (V-HANDLING); **TC.9** implement optional buyer business profile fields per §1.10 (seller CSV export deferred — D-DOCKET).

Acceptance: optional buyer business profile fields follow §1.10 (seller CSV export deferred — D-DOCKET). Race-safe inventory; all allowed and forbidden transitions have table-driven tests; no Stripe SDK, live credentials or provider calls; buyer and seller see the agreed instructions; friend collection works with the same code; case can be opened after transfer in the model.

Gate evidence: transition-test output, including 100 repeated runs of the stock concurrency test with no oversell; fake-provider walkthrough and founder sign-off on buyer/seller instructions. Leave unresolved D-CW as a live-sale blocker.

### Stage D — Stripe and money controls

Tasks: **TD.1** complete Stripe Connect Express test-mode onboarding; **TD.2** implement separate charges and transfers behind payment adapter and Stripe UI for cards, Apple Pay and Google Pay; **TD.3** verify wallet domain/account eligibility under V-WALLET; **TD.4** add signed, idempotent webhook intake and reconciliation; **TD.5** implement refund, transfer, reversal and recovery ledger; **TD.6** implement 24-hour settlement hold, case holds, Stripe-dispute cases and daily stale-order alerts; **TD.7** add transition/refund tests for T13-T15 and stale-order detection; **TD.8** decide D-PR and D-STALE; **TD.9** answer Q1-Q3 and confirm Q8.

Acceptance: test-mode card payments and eligible Apple Pay/Google Pay UI paths are checked alongside refunds/transfers; duplicate and out-of-order events are safe; no transfer occurs during hold or unresolved case; seller share/commission snapshots are auditable; post-transfer buyer refund path records seller recovery independently. Do not enable live mode until legal/Stripe suitability (Q1), margin (Q3), account review and all pre-live items are resolved.

Gate evidence: test-mode reconciliation export, refund/transfer failure walkthrough, T13-T15 and stale-order job tests, reviewed D-PR/D-STALE, V-WALLET result, Q1/Q3 evidence and Stripe account status.

### Stage E — Founder operations and pilot readiness

Tasks: **TE.1** create seller review, daily case, refund and reconciliation queues; **TE.2** implement kill switch and audit reports; **TE.3** build seller earnings view; **TE.4** plan manual catch-alert broadcast; **TE.5** recruit 3-5 business buyers first, then up to 10 consumers; **TE.6** hold a 30-minute feedback call with each pilot fisher every fortnight; **TE.7** set D-MET targets; **TE.8** founders post fisher stories during pilot in `04_Brand_and_Marketing`; **TE.9** complete Q4-Q7, D-CW and D-LC; **TE.10** review strike thresholds and daily case SLA assumptions.

Acceptance: founders can pause ordering, see due cases and evidence, issue approved refunds, review seller documents and view account history; manual buyer-alert process is rehearsed; demand sequence, fisher calls, metric definitions/targets and story owner are recorded. Q4, Q5, Q7 and D-CW must be complete before first live sale.

Gate evidence: signed pilot runbook, named daily reviewer, completed seller/buyer recruitment list, approved pickup permissions, decision register and rehearsed manual alert.

### Stage F — Hardening and go-live

Tasks: **TF.1** enable Railway Postgres PITR; **TF.2** execute and document restore drill; **TF.3** verify admin MFA, allow-list, audit coverage, rate limits and secret scanning; **TF.4** test backups, webhook outage, refund failures, no-show and kill switch; **TF.5** run a k6 load test with 50 concurrent buyers on one listing; record error rate and latency and confirm no oversell; **TF.6** confirm privacy policy/offshore disclosure, insurance, domain spelling decision and support contact; **TF.7** reconcile all live-money/legal launch blockers and obtain founder go-live approval.

Acceptance: restore succeeds with evidence; Stage F load-test results record error rate and latency and confirm no oversell; no P1/P2 open security or money defects; all manual operations have an owner; Q1-Q8 and D-CW/D-PR/D-MET/D-LC status is visible; no live launch with unresolved first-sale prerequisites. Live enablement is an explicit founder action after this gate.

Gate evidence: restore log, access/audit checklist, Stage F load-test results (error rate, latency and no oversell), end-to-end pilot rehearsal, decision register, insurance and privacy evidence, signed founder go-live record.

## 2.13 Task prompt template and PR review checklist

Use this prompt for one task at a time:

> Implement only **[T-ID and title]** from this roadmap. First read `AGENTS.md` and the relevant data model/API/state transition. Do not expand scope or change locked decisions. Before editing, list files you expect to touch and the acceptance criteria. Use the existing dependency versions and patterns. Add failure-path and authorization tests. Do not add a package without the required dependency note. Do not use real Stripe calls before Stage D. After editing, run the required checks, report files changed, evidence, deviations and unresolved VERIFY/DECISION IDs. Stop if requirements conflict; document the conflict instead of guessing.

Review every PR:

- [ ] One task and stage only; linked T-ID and acceptance criteria.
- [ ] No locked decision changed; any proposed change has an ADR and Zeyada approval.
- [ ] Route/service/repository/domain boundaries followed.
- [ ] Authorization enforced server-side; seller and buyer ownership tested.
- [ ] Money uses integer cents; weight uses integer grams; timestamps use UTC and Brisbane display.
- [ ] State changes use the transition service and audit log; cases remain separate.
- [ ] Stock/payment/refund/transfer paths are transactional and idempotent where required.
- [ ] Secrets and personal data are absent from code, logs and test fixtures.
- [ ] Schema/migrations and failure-path tests included.
- [ ] CI checks, migration review and definition of done pass.
- [ ] Roadmap/data model/ADR and open questions updated.

## 2.14 AGENTS.md contents

Place this self-contained rule list in repository-root `AGENTS.md` before feature work:

1. Follow this roadmap and L1-L10. Do not change scope or make business/legal/tax decisions. Stop and report conflicts with an ID.
2. Build one numbered task at a time and stage in order. No real payment-provider code before Stage D. Stage C payment behavior uses only the in-memory fake.
3. Keep web presentation, API routes, services, repositories, domain logic and external adapters in their assigned layers. No database access in the web app or routes.
4. Use TypeScript strict, Zod validation, typed errors and stable error codes. No `any`, empty catch, untracked TODO, commented-out code or placeholder responses.
5. Store money as integer AUD cents, weight as integer grams, timestamps UTC; display/use Brisbane time. Never use floating point for money.
6. Use forward-only migrations, database constraints, transactions and conditional stock updates. Never hard-delete financial records.
7. Make payment, refund, reversal, transfer, jobs and webhook processing idempotent. Never mark payment/order success from browser input.
8. Enforce authentication, role and resource ownership in API. Founder routes require the allow-list and are audited; MFA is deferred for the pilot (D-08). Audit all state, admin and money actions.
9. Minimise personal information. Keep secrets out of code/logs. Keep files private; use signed URLs/proxy. Do not store seller identity documents.
10. Add table-driven allowed/forbidden transition tests, money tests, race tests and failure-path tests. Use real Postgres for integration tests.
11. Follow dependency review, Git/CI, PR and definition-of-done rules in §2.4. Do not add dependencies without evidence and approval in the PR.
12. Update tests and relevant data model/docs. Report exact evidence, changed files, deviations and unresolved IDs. Never invent API or provider behavior; verify current official documentation.

## 2.15 AI failure modes and guardrails

| Failure mode | Guardrail |
|---|---|
| Reintroduces excluded feature or role | Check L1/L9 and §1.7 before planning; reject scope drift. |
| Changes money, timing, weight or status rules | Treat L3-L8 and §2.6 as exact; require decision ID and approval for change. |
| Marks order paid from browser or scans an invalid code | Only verified provider events mark payment; transition service validates actor/time/code. |
| Transfers on scan or before holds/cases resolve | Settlement job checks eligibility, funds and hold; transfer confirmation is required. |
| Uses floating-point money or approximate stock | Integer cents/grams, database constraints and conditional stock update. |
| Leaks another buyer/seller data | Test authorization and ownership on every endpoint; deny by default. |
| Stores sensitive documents or exposes bucket | Stripe handles identity; private storage, restricted OneDrive originals and short-lived access. |
| Trusts duplicate/out-of-order events | Unique provider event ID, idempotency keys and reconciliation. |
| Invents provider API, law, tax or fee facts | Verify official current source and record source/date, or add owned VERIFY item. |
| Silently changes a locked stack choice | ADR and Zeyada approval required. |

## 2.16 Costs, prerequisites and external references

- Do not commit to vendor spend from earlier estimates. Confirm current prices and needed plan before purchase; Q3 covers payment economics and V-CLERK covers authentication pricing.
- Required external accounts: company business bank account; domain after Q6; GitHub; Railway; Clerk; Stripe Connect; transactional email provider; Apple/Google developer accounts are not needed for web-only v1.
- V-RAILWAY and V-RUNTIME are verified (see VERIFY-LOG); do not assume a feature or service limit from this design.
- For current fishery and seafood-scheme requirements, use official guidance when reviewing individual sellers: [Business Queensland commercial fishing licence](https://www.business.qld.gov.au/industries/farms-fishing-forestry/fisheries/authorities/licences/primary-commercial-fishing), [Queensland commercial fisher licence](https://www.business.qld.gov.au/industries/farms-fishing-forestry/fisheries/authorities/licences/commercial-fisher), [Safe Food Queensland seafood scheme](https://www.safefood.qld.gov.au/food-business/want-sell-supply/seafood-scheme/), and [Queensland seafood sales dockets](https://www.business.qld.gov.au/industries/farms-fishing-forestry/fisheries/commercial/report/notices/sales-dockets). These links guide seller checks; this roadmap does not claim a platform-level government approval is required.
- The ATO's current GST registration guidance and food list are linked from L7. Keep the agreed turnover monitoring and effective-date behavior; Q2 verifies the marketplace accounting/receipt treatment.

## 2.17 Post-pilot backlog

Do not build during pilot: planned-trip announcements with pre-orders or alerts; opt-in email alerts by pickup point (after V-ALERT); platform price guidance based on its own recent sale prices by species; prepaid share, weekly share or subscription; optional delivery partner. Reassess only after D-MET results and a founder decision.


