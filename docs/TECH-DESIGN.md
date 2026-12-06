# JustFishd — Technical Design v1

Status: reviewed by Zeyada; all open decisions recorded by 22 November 2026. Created 18 November 2026. Nothing in this document is implemented until Zeyada approves the relevant build stage.

## 1. Purpose and document hierarchy

| Document | Role | Wins on |
|---|---|---|
| `docs/ROADMAP.md` | Product policy, locked decisions L1-L10, build stages, acceptance gates | Business decisions |
| `docs/TECH-DESIGN.md` (this) | Architecture, data model, state machines, API, integration contracts, engineering guardrails | Technical detail |
| `docs/TRACKER..docx` | Owners, status, launch tasks, pilot feedback | Who/when |
| `docs/BUILD-LOG.md` | Chronological build progress; "where are we, what's next" snapshot | Progress and resumption |
| `docs/VERIFY-LOG.md` | Provider/infrastructure facts with URLs and dates; prerequisite for integration code | Evidence |

Conflict rule: if this document and the roadmap disagree on a business rule, the roadmap plus a Zeyada decision wins. If they disagree on technical detail, this document wins (updated by PR). Any change to a locked decision (L1-L10) requires an ADR and Zeyada's approval. When a change is approved, both documents are updated in the same PR.

## 2. Decision register (founder decisions, 18 November 2026)

| ID | Decision | Status |
|---|---|---|
| D-01 | Product/company name is **JustFishd** (resolves the Q6 spelling question). Domain availability confirmed (Zeyada, 22 November 2026); purchase is a founders task pending ABN — tech treats the domain as owned. Trademark registration deferred to post-pilot unless a search finds a live conflict. | Decided |
| D-02 | The weekly share (breakthrough B2) is **post-pilot, not in the pilot**: on 18 November 2026 Zeyada decided the pilot focuses on acquiring users; the share returns after D-MET. B1 (per-trip catch-to-order) stays folded into B2 — the proven external pattern is the recurring share (Skipper Otto, Sitka Salmon Shares). On 22 November 2026 the model was revised per D-02b: free follower notifications first, opt-in auto-order later. The design is defined now (§§5.2, 6.2) so the schema is share-ready, but no share code is built in the pilot. | Decided |
| D-02b | Weekly share, revised 22 November 2026: **no membership fee — following is free.** First post-pilot release: a seller publishes a "weekly share" listing (fixed grams/price); followers are notified and order manually, first-come. Later upgrade: at checkout on a share listing the buyer explicitly chooses **auto-buy always** (saved card; one cycle order per week; cancel anytime; skipped weeks never charge; no prepaid season credit) or **this order only** (one-off purchase) — and notify-only following remains for those who never want automatic charges. The explicit choice prevents surprise charges. | Decided (Zeyada, 22 November 2026) |
| D-02c | **No stock priority, ever** (closed by the D-02b revision, 22 November 2026): share listings are visible to all buyers and stock is first-come for everyone; auto-order cycles (upgrade) are generated at listing-publish time and race like manual buyers; skipped cycles never charge. | Decided (Zeyada, 22 November 2026) |
| D-03 | L2 unchanged for the pilot: **no delivery**. The data model and order flow are delivery-ready (`delivery_method` column, address snapshot). Post-pilot phases: P1 = fisher-run delivery windows, P2 = third-party dispatch behind an interface. Never: own fleet. | Decided |
| D-04 | B3 (fisher back-office: CSV export now, docket/GST/payout reporting later) and B4 (B2B-first demand) adopted as positioning. Pilot schema impact: only the §1.10 optional buyer business fields plus the seller CSV export (the CSV export is pilot-deferred by D-DOCKET, 28 November 2026). | Decided |
| D-DOCKET | Decided 28 November 2026 (Zeyada, after V-DOCKET evidence): the seller-only CSV docket export is **deferred out of the pilot** — pilot orders are consumer sales, which never require a sales docket (Fisheries (General) Regulation 2019 s 109 applies only to buyers who resell). The optional buyer business fields stay. Revisit the export before any B2B feature; it remains post-pilot per D-04. | Decided |
| D-LC | Decided 28 November 2026 (Zeyada): **default late-cancellation policy** — a seller may cancel free of charge until **24 hours before the pickup window starts**; later cancellations incur **A$10 per order** (1000 cents). **Per-seller override**: each seller can set their own cutoff (0–72 h) and penalty (A$0–A$50) for future orders only; founder-reviewable. Penalties are recorded from Stage B (schema fields on `seller_accounts`; event-level record in `order_events`); monetary enforcement arrives with payouts (Stage D) — until then penalties are recorded, no cash moves. The buyer's refund on a seller cancellation stays mandatory and separate (L8); the penalty is platform↔seller. Pattern evidence (platform default + per-listing override): Airbnb host-chosen cancellation policies (see VERIFY-LOG D-LC-EVIDENCE). | Decided |
| D-05 | Delivery fee (introduced in P1) is **excluded from the commission base**; commission applies to the item total only. | Decided (Zeyada, 22 November 2026) |
| D-05b | The delivery fee recipient follows the delivery method: `seller_run` → paid in full to the seller (they delivered); `third_party` → collected by the platform to cover the dispatch provider's cost (any platform margin on dispatch is a future pricing decision). | Decided (Zeyada, 22 November 2026) |
| D-07 | V-PHOTO decided (delegated to AI by Zeyada, 18 November 2026): accept JPEG/PNG/WebP up to 10 MB; server-side resize to 1600 px longest edge, JPEG quality 80, EXIF/GPS stripped; reject HEIC and images under 400 px longest edge; one required photo per listing; private bucket, random keys, signed URLs 15-minute TTL, `Cache-Control: private, max-age=300`. | Decided |
| D-06 | Build roles: the AI (Qoder) writes all code; Zeyada reviews every PR, tests on staging, approves stage gates, and performs human-only tasks; Abdel and Tamer handle legal/supply items through the tracker. | Decided |
| D-08 | **Founder MFA deferred for the pilot** (Zeyada, 28 November 2026): founder admin routes use the allow-list plus audit only; Clerk stays on the free Hobby plan (no MFA). Revisit MFA (Clerk Pro) at the Stage F gate. | Decided |
| D-09 | **Q1/Q3 pulled forward** (Zeyada via delegation, 28 November 2026): the Stripe custody legal check (Q1) and the unit-economics calculation (Q3) must be answered before Stage D *coding* starts, not merely before live mode. | Decided |
| D-10 | **Shared domain package** (Zeyada via delegation, 28 November 2026): Stage B adds `packages/domain` (`@justfishd/domain`) — pure domain types and rules (money, weight, entities; no I/O) shared by api and worker. DB schema and migrations stay in the api app; the worker gains `@justfishd/contracts` + `@justfishd/domain` dependencies at Stage B. | Decided |

## 3. Scope phases

- **P0 — Pilot (now):** pickup-only ordering and collection, seller/founder/admin portals, Stripe test mode (Stage D), then live with one boat and ~10-15 buyers after Stage F. No delivery, no subscriptions — the pilot's job is acquiring users and validating demand (D-02).
- **P1 — Fisher-run delivery + weekly share (post-pilot, after D-MET):** seller defines delivery zones/windows with a flat fee (handover scan at the drop-off point; no driver marketplace, no routing engine); the weekly share launches as free follower notifications (D-02b), with opt-in auto-order as a later upgrade.
- **P2 — Third-party dispatch (post-pilot, only if D-MET data supports it):** dispatch providers behind the `DispatchProvider` interface (defined now, implemented later). Requires V-DISPATCH verification (provider T&Cs for raw seafood transport, per-order cost) before any code.
- **P3 — Back-office SaaS (post-pilot):** docket PDF generation with 5-year retention, GST turnover reporting, payout statements, catch log. Seeded by the pilot's CSV export and audit data.
- **Never:** own refrigerated fleet, driver marketplace, processing/prepared products (L2/L9).

## 4. Architecture

### 4.1 Runtime topology

```
Browser ──> Next.js (apps/web, presentation only)
                │ HTTPS /v1
                ▼
Stripe webhooks ──> Fastify API (apps/api) ──> Postgres (Railway, Drizzle)
                       │        │
                       │        └──> Clerk (auth), S3-compatible bucket, email provider
                       ▼
              pg-boss queues (in Postgres)
                       │
                       ▼
              Worker (apps/worker) ──> reservations, notifications, settlement, reconciliation, follower notifications (post-pilot)
```

Rules: the web app never touches the database; the API never holds business logic in routes; the worker only runs jobs through services. Stripe webhooks enter the API, are signature-checked and persisted to `stripe_events`, acknowledged 2xx, then processed asynchronously by the worker.

### 4.2 Layering

| Layer | Responsibility | Forbidden |
|---|---|---|
| Routes | Parse/validate HTTP input, authenticate, call service, shape response | Business logic, DB access |
| Services | Business rules, authorization, transaction boundaries | SQL |
| Repositories | Database access (only layer with SQL) | Business rules |
| Domain | Pure functions: pricing, eligibility, stock, time windows, state transitions | I/O |
| Adapters | Clerk, Stripe, storage, email, dispatch — behind interfaces | Leaking provider types into services |

Modules import each other through public index files only; lint enforces boundaries.

### 4.3 Monorepo layout (locked L10)

```
apps/web        Next.js App Router, buyer/seller/founder route groups
apps/api        Fastify routes, modules, services, repositories, domain, migrations
apps/worker     pg-boss jobs using shared domain/services
packages/contracts  Zod schemas, status enums, error codes, API types (single source of truth)
packages/domain     Pure domain types and rules (money, weight, entities; no I/O) — shared by api/worker from Stage B (D-10)
packages/config     TypeScript, lint, formatting configuration
docs            this design, ADRs, verify-log, data model, test plans, stage-gate evidence
```

### 4.4 Environments

- **Local:** Docker Compose Postgres, fake payment/dispatch/identity providers, no real credentials ever.
- **Staging:** Railway Singapore, separate DB/bucket, Stripe test mode only after Stage D; no live customer data.
- **Production:** Railway Singapore, tagged releases, founder approval; live payments only after the Stage F gate.

## 5. Data model

Conventions: `snake_case`; UUID primary keys; `created_at`/`updated_at` on every table; `timestamptz` UTC; money = `bigint` cents; weight = `int` grams; index every FK; invariants enforced with CHECK/UNIQUE/NOT NULL/FK, not only app code; financial tables never hard-delete; Postgres enums are append-only (`ALTER TYPE ... ADD VALUE`); DB enum values in `apps/api/src/db/schema.ts` mirror `@justfishd/domain` (compile-checked via `satisfies`), and API-visible enums are mirrored in `packages/contracts`.

### 5.1 Pilot tables

- `users`: `auth_subject` unique, email, display name, status active/paused.
- `seller_accounts`: ABN, `legal_name` (required), optional `trading_name`, display name, boat name, port, primary method (line/net/other), optional bio, status draft/pending/approved/rejected/paused, Stripe account id, payout-enabled state, approved_at/by, late-cancellation policy `cancel_cutoff_hours` default 24 (platform bounds 0–72) and `cancel_penalty_cents` default 1000 (bounds 0–5000) — D-LC. Accounts are created through the A-08 sign-up application: any signed-in user applies (draft), edits while draft/rejected, submits for founder review, and is rejected back for edits. Allowed status transitions (domain, DB-enforced via conditional update in code): draft→pending, rejected→pending, pending→approved|rejected, approved→paused, paused→approved. No identity documents.
- `buyer_profiles`: user id; optional business name, ABN, Safe Food accreditation number, business address (per §1.10, shared only with the seller for that buyer's order).
- `seller_members`: user id + seller account id; one owner user in v1.
- `vessels`: seller account, vessel name, boat mark, licence and permitted fishery/species symbols.
- `seller_documents`: seller/vessel, kind (fishing authority, fisher licence, Safe Food accreditation, pickup permission), private storage key, MIME, size, checksum, `valid_until`, uploader.
- `species`: common name, active, `handling_note` ≤280 chars, `cooking_tip` ≤280 chars, optional fishery `symbol` (1–8 chars; null denies publish by default — TB.5).
- `pickup_points`: name/address, status proposed/approved/inactive, `proposed_by_seller_account_id`, permission evidence.
- `seller_pickup_points`: seller + point, `permission_confirmed_at`, `confirmed_by`, `evidence_note`; unique (seller, point).
- `listings`: seller, vessel, species, approved pickup point linked to seller, status draft/published/closed/cancelled, total/available grams, `min_grams`, `price_per_kg_cents`, `caught_at`, seller-declared method/port/area, optional `size_note` ≤60 chars, one required photo key (D-07 limits), pickup window start/end (contract schema enforces L5: 60–240 minutes long and starting in the future — Stage C reservations depend on this), displayed-content snapshot (`display_seller_name`, `display_boat_name` from the seller profile, `display_vessel_name` and `display_boat_mark` from the verified vessel record, `display_species_name`, `display_pickup_point_name`, `display_pickup_point_address` — captured at create and draft edit), **`delivery_zone_id` nullable** (defined now, used in P1). Public catalogue queries return only published listings whose seller is `approved` and whose pickup point is `approved` and linked to that seller (proposer or confirmed link row), so pausing a seller or deactivating/unlinking a point removes its listings from the catalogue; paused sellers keep ownership access to their own listings (cancel/close/list) via an any-status account lookup (audit A-01).
- `orders`: buyer, listing, seller, status enum `payment_pending | expired | paid | ready | collected | transfer_pending | transferred | cancelled | refunded`, grams, `item_total_cents`, `commission_cents`, `total_cents`, `delivery_method` (pickup now; seller_run/third_party added in P1/P2), `delivery_fee_cents` default 0, `delivery_address` jsonb nullable snapshot (P1), reservation expiry, late-cancellation policy snapshot `cancel_cutoff_hours`/`cancel_penalty_cents` captured at order creation (D-LC: per-seller overrides apply to future orders only), cancel reason/time/actor, no-show time/reason, handover acceptance time, collected at/by, issue-window end, `on_hold` bool, `hold_reason`, `refunded_cents`, idempotency key unique per buyer. CHECK: `total_cents = item_total_cents + delivery_fee_cents`; `commission_cents` snapshot from creation.
- `order_events`: append-only status/cancellation/no-show/handover events with actor, reason, time, pickup point, optional photo/statement, and the recorded penalty amount where a late-cancellation penalty applies (D-LC). The actor is snapshotted as the auth-subject text (`actor_user_id`, `actor_email`, optional `actor_role`) mirroring `audit_log` — founders have no `users` row — and is null for system events (the expiry sweep, provider webhooks). Kinds: `status_changed | cancelled | no_show_reported | handover`; CHECKs: `status_changed` rows require both `from_status` and `to_status`, and `penalty_cents` stays within 0–5000 (D-LC). Order creation is not an event: the `orders` row itself is the creation record.
- `account_events`: seller/buyer account, order, event type/reason/time, founder review outcome.
- `payments`: order, provider (fake | stripe), provider intent/charge ids, amount cents, currency AUD, method (card/apple_pay/google_pay), status, failure code. Partial unique index: one successful payment per order.
- `transfers`: order, provider transfer id, seller amount cents, status, amount reversed. One successful transfer per order.
- `refunds`: order, provider refund id, amount, reason, initiator, status; tracks partial amount and post-transfer seller recovery.
- `cases`: order, type (buyer_issue | seller_no_show | buyer_no_show | stripe_dispute), open/resolved, timestamps/evidence/resolution/reviewer. Post-transfer cases allowed. A case is never an order status.
- `stripe_events`: unique provider event id, type, received/processed time, status, error.
- `notification_outbox`: recipient, template, payload, unique dedupe key, status, attempts, retry time.
- `platform_settings`: effective-dated commission bps (1000), buyer fee (0), reservation minutes (10), grace minutes (30), scan window, order kill switch, GST registration status/effective date, **`delivery_enabled` bool default false** (P1). Audited admin changes.
- `audit_log`: append-only, enforced at the database level (migration 0006: BEFORE UPDATE/DELETE row triggers + a BEFORE TRUNCATE statement trigger raise for every role — including the table owner — plus `REVOKE UPDATE, DELETE ... FROM PUBLIC`; no update/delete paths in code) — actor id/email, role, action (founder gate grants/denials + seller transitions + pickup-point/species/listing admin and seller actions + order creation and founder order transitions), `target` route, optional `entity_type`/`entity_id`, `before`/`after` jsonb, request id, IP, time. Every transition, admin/money action and scan attempt. Retiring old rows is a deliberate maintenance step that first drops the triggers.
### 5.2 Future tables (defined now, built post-pilot)

Delivery (P1/P2):

- `delivery_zones` (P1): seller, label, window start/end (Brisbane time-of-day rules), `flat_fee_cents`, active.
- `delivery_tasks` (P1/P2): unique per order, method (seller_run | third_party), provider, provider task id, status (proposed | quoted | assigned | in_transit | delivered | failed), `quote_cents`, tracking url, evidence key.

Weekly share (after D-MET; D-02b revised 22 November 2026 — no membership fee, following is free):

First release (notify-only):
- `seller_followers`: buyer, seller account, followed_at; unique (buyer, seller account). Publishing a share listing notifies followers through `notification_outbox`.
- `listings.is_share` (added column): marks the seller's weekly share listing; species nullable only when `is_share` (CHECK (`species_id` IS NOT NULL OR `is_share`)).
- `platform_settings.shares_enabled` (added setting).

Later upgrade (opt-in auto-order; per-user choice; D-02b):
- `orders.order_source` / `orders.subscription_id` (added columns): manual | subscription_cycle.
- `subscriptions`: buyer, seller account, status (active | paused | cancelled), `next_cycle_at` (Brisbane-based weekly schedule stored as UTC), provider customer/payment-method refs (nullable until a method is saved), paused_at, cancelled_at.
- `subscription_cycles`: subscription, `listing_id` (the share listing used), `order_id` nullable unique, cycle start/end, status (scheduled | order_created | skipped | failed), `skip_reason` (no_listing | insufficient_stock) when skipped, unique (`subscription_id`, `cycle_start`). Invariant: at most one cycle row and one `order_created` cycle per subscription per week.
- `buyer_payment_methods`: buyer, `provider_customer_id`, provider payment-method id, last4, brand, status. Card data never stored on our servers.
- `platform_settings.subscriptions_enabled` (added setting).

### 5.3 Invariants

Available grams never negative or above total; active reservations reconcile to stock; one successful payment/transfer per order; only approved sellers with current documents, enabled payouts and permitted pickup can publish; the TB.5 publish gate enforces at publish time that the seller is approved, the three required document kinds are current (expiring within 30 days is allowed, expired is not), the species symbol matches a vessel permitted symbol (a null species symbol denies by default), and the pickup point is approved and linked to that seller — a blocked publish is a typed 400 `PUBLISH_BLOCKED` listing per-blocker details and is audited fail-closed; a listing pickup point must be approved and linked to that seller; every status/admin/money action audited; no cross-buyer/seller data exposure; sellers see buyer details only for their own orders; a delivery task (when introduced) is unique per order. Post-pilot (subscriptions): at most one cycle order per subscription per week.

## 6. State machines

Only one domain transition function writes `orders.status`. Reject illegal transitions. Cases stay separate records; an order carries `on_hold`/`hold_reason` instead.

### 6.1 Order machine (pilot core, unchanged from roadmap §2.6)

T1-T16 as specified in the roadmap, including: T1 reservation (conditional stock UPDATE, 10 minutes), T2 verified payment only (never browser input), T3/T3a expiry and late-payment handling, T4 ready, T5 scan (window start −15 min to end +30 min; QR HMAC token `/c/<token>` and 8-char fallback code derived from HMAC, never stored; 5 failed manual entries per seller per 10 min locks manual entry only; constant-time lookup), T6a/b cancellation/refund, T7-T8 transfer hold and settlement, T9/T10 no-show holds, T11-T15 cases and refund paths, T16 no-show seller payment. Forbidden source/target pairs are tested table-driven.

TC.2 ships the machine's machinery (the routes arrive with TC.4-TC.7): the domain map `canTransitionOrder` (packages/domain) is the only authority on allowed pairs and is tested for every one of the 9×9 source/target pairs, tagged with their T-IDs; the repository's single writer `transitionOrderStatus` pins the `from` status with a conditional `UPDATE ... WHERE id AND status = $from` and appends the matching `order_events` row in the same transaction, so a stale observed status loses the race as a typed 400 `INVALID_ORDER_STATUS_TRANSITION` (both the forbidden pair and the lost race use that code, mirroring the TB.2/TB.3 pattern). Buyer and seller transitions are recorded by the event row itself (actor snapshot); founder transitions additionally write `audit_log` through `AuditWriterPort` fail-closed — the attempt entry is written before the conditional update (an audit failure aborts with no state change) and a lost race appends a null-after correction (A-06). The expiry sweep (T3) appends one system `order_events` row per expired reservation with a null actor; no event is written at order creation (the `orders` row is the creation record). Per-transition order columns (`cancel_reason`/`cancelled_at`/`cancelled_by`, `collected_at`/`collected_by`, `handover_accepted_at`) are set by their owning tasks' methods, not by the generic transition.

### 6.2 Weekly share machine (defined now, built post-pilot after D-MET — D-02b revised)

Not built in the pilot (D-02). The machine is fully designed here so the post-pilot work needs no new design.

First release — notify-only (no membership fee, no stored cards):
- Buyer follows a seller (free). Seller publishes a share listing → followers are notified via `notification_outbox`; each follower orders manually, first-come (D-02c: no stock priority, ever). No follow-up machinery: nobody is charged unless they place an order.

Later upgrade — opt-in auto-order (at checkout on a share listing the buyer explicitly chooses **auto-buy always** vs **this order only**; notify-only following stays for those who never want charges — the explicit choice prevents surprise charges):
- `active → paused → active`; `active | paused → cancelled` (terminal). Paused/skipped cycles never charge.
- Cycle generation (daily job): for each active subscription with `next_cycle_at <= now`, the job first honors the order kill switch and `subscriptions_enabled`, then looks for the seller's **published share listing with available stock** (first-come). If found, it creates a normal order (`order_source = subscription_cycle`) at the share listing's grams/price and charges the saved payment method off-session. The order then follows the standard T1-T16 machine — no special order states.
- **No share listing published → cycle `skipped` (`no_listing`), no charge** — the "catch didn't happen" path. **Insufficient stock at generation → `skipped` (`insufficient_stock`), no charge** — a sold-out catch must never pause or penalize the buyer.
- Payment failure → cycle `failed` and the buyer is notified. A late successful charge is handled by T3a (re-reserve if stock remains, otherwise full refund). Two consecutive failed cycles pause the subscription and notify the buyer; a single failure does not pause.
- A cycle order is refundable/cancellable under the same rules as manual orders, including buyer no-show and cancellation rules.

### 6.3 Delivery machine (defined now, built P1/P2)

- `pickup` (pilot): T5 as-is.
- `seller_run` (P1): proposed → quoted → assigned → in_transit → delivered | failed. The handover scan at the drop-off point records acceptance (T5 with the delivery window replacing the pickup window). Failure → founder case; no automatic refund beyond existing rules.
- `third_party` (P2): proposed → quoted → dispatched → in_transit → delivered | failed, driven by DispatchProvider webhooks (idempotent, signature-verified, persisted like Stripe events).

## 7. Money and time rules (pure domain functions, no I/O)

- `item_total_cents(price_per_kg_cents, grams)` = round-half-up(`price * grams / 1000`). Integer form: `(price * grams + 500) / 1000` (integer division). Never floating point.
- `commission_cents(item_total_cents, bps)` = round-half-up(`item_total * bps / 10000`). Integer form: `(item_total * bps + 5000) / 10000`. Pilot: 1000 bps = 10%.
- Seller share = `item_total − commission`. Property: commission ≥ 0, seller share ≥ 0, commission + seller share = item total.
- Buyer fee = 0 (L3). `order_total = item_total + delivery_fee`; pilot `delivery_fee = 0`. D-05: commission base excludes the delivery fee.
- All totals are **snapshotted once at order creation and never recomputed**, except the D-PR partial-refund allocation once that decision is made.
- Time: store `timestamptz` UTC; business rules (pickup windows, grace, 24-hour hold, weekly cycles) are computed in `Australia/Brisbane` (fixed UTC+10, no DST). Helpers: `brisbaneNow()`, `toBrisbane(ts)`, window checks. Scan validity: from window start −15 minutes to window end +30 minutes (T5).
- D-LC late cancellation: a seller cancellation is late when `cancelled_at` is strictly after `pickup_window_start − cancel_cutoff_hours` (free exactly at the cutoff instant — "free of charge up to 24 hours before"); the recorded penalty is then the order's snapshotted `cancel_penalty_cents` (bounds 0–5000), otherwise 0. Implemented by `evaluateLateCancellation` in `@justfishd/domain`; recorded on the cancellation `order_events` row from Stage C; money moves only with payouts (Stage D). Property: penalty ∈ {0, policy amount}.
- Weight: integer grams, 100 g steps, never below the listing minimum (A-ORDER-MIN).
- Required property tests: rounding at .5 boundaries; non-negative shares; zero buyer fee keeps order total = item total; parallel last-stock orders never oversell (100 runs); subscription cycle creates at most one order per week.

## 8. API surface

Auth model: deny by default — every route requires authentication unless explicitly public (health/readiness and the public catalogue: `GET /v1/species` active only, `GET /v1/pickup-points` approved only, `GET /v1/listings` published with stock only, `GET /v1/listings/{id}` published only, `GET /v1/listings/{id}/photo` published only). The web app forwards the Clerk session token as a Bearer token on every API call; the API verifies it through `IdentityProvider` on every request. Roles: buyer (default), seller (approved `seller_members` row), founder (allow-list; MFA deferred for the pilot — D-08). Seller sign-up (A-08): any signed-in user applies through `/v1/seller/application` — the application creates the `users` row (if missing), a draft `seller_accounts` row and the ownership `seller_members` row in one transaction, then moves draft→pending on submission for founder review (TB.2 approve/reject); rejected applications can be edited and resubmitted, and draft applicants can already attach evidence documents. Stage A role resolution (TA.2): the founder allow-list comes from the `FOUNDER_ALLOWLIST` env (comma-separated Clerk userIds or emails, emails case-insensitive; empty = deny), and seller membership is resolved through `SellerMembershipRepositoryPort` — since TB.1 a real Postgres-backed repository over `seller_accounts`/`seller_members` (membership matches the Clerk `auth_subject` on `users`, not the internal uuid); unit tests inject in-memory stubs through the DI seam. Route groups opt into enforcement via `requireRole(app, 'seller' | 'founder')` (TA.3): an onRequest hook resolves the session role and throws `FORBIDDEN`; roles are cumulative (founder passes seller gates); buyer-owned data is protected by ownership checks, not role gates. The first seller/admin route groups shipped with TB.2–TB.5. Founder gates are self-auditing (TA.4 — the compensating control for deferred MFA, D-08): every attempt, granted or denied, is appended through `AuditWriterPort` (actor, action, target route, request id, IP, time) before the decision; since TB.2 the default writer is `PostgresAuditWriter` over the real `audit_log` table, and admin seller transitions (TB.2: approve/reject/pause/resume, `INVALID_SELLER_STATUS_TRANSITION` on any other move) are audited through the same writer with `entity_type`/`entity_id`/`before`/`after` — written before the conditional `UPDATE ... WHERE status = $from`, so an audit-write failure fails the request with no state change (fail-closed), and a denied or lost-update attempt is recorded with `after: null` and surfaces as a 400; audit-write failure fails the request (no unaudited founder access). TB.3 applies the same pattern to pickup points: domain transitions `proposed → approved|inactive`, `approved → inactive` (inactive covers refusal; `canTransitionPickupPoint` rejects everything else with `INVALID_PICKUP_POINT_STATUS_TRANSITION`), audit actions `pickup_point_approved|deactivated|linked`, approval records founder-entered permission evidence and auto-links the proposing seller transactionally, linking a further seller to an approved point is audited and a duplicate link returns `PICKUP_POINT_LINK_EXISTS` (409) backed by the unique (seller, point) index; seller-side resolution goes through the colocated `SellerAccountResolverPort` (same Postgres repository, port-per-consumer). Ownership checked server-side on every resource. Zod validates every request; unknown fields rejected. One error envelope: `{ code, message, requestId, details }`. Cursor pagination with enforced max page size. UUIDs only. Rate limits (shipped for uploads, audit A-11): `@fastify/rate-limit` adds an onRequest hook keyed by client IP (with `trustProxy` the IP resolves through `X-Forwarded-For`); every route gets the global default 300/min/IP and the two upload routes a stricter 20/min/IP; exceeding returns the typed envelope with code `RATE_LIMITED` (429) plus `retry-after`/`x-ratelimit-*` headers. Sign-in-adjacent, scan and order-route limits ship with those routes. CORS (shipped TC.3, V-CORS): `@fastify/cors` registered before auth with a callback origin allow-list parsed from `CORS_ALLOWED_ORIGINS` (comma-separated exact origins, no wildcards; non-production defaults to `http://localhost:3000`, production refuses to boot without it); `allowedHeaders` fixed to `content-type, authorization, idempotency-key, x-request-id`; preflight OPTIONS is answered by the plugin's onRequest hook before auth runs (Fastify skips remaining onRequest hooks once the reply is sent), disallowed origins get no `Access-Control-Allow-Origin` header, and the actual request is still authenticated.

Pilot endpoints (v1):

| Area | Endpoints | Access |
|---|---|---|
| Health | `GET /healthz`, `GET /readyz` | Public; ready checks DB |
| Catalogue | `GET /v1/species`, `GET /v1/pickup-points` (shipped — approved points only), `GET /v1/listings`, `GET /v1/listings/{id}`, `GET /v1/listings/{id}/photo` (shipped TB.7 — 302 to a 15-minute signed URL, `Cache-Control: private, max-age=300`; drafts/unknown → 404) | Public listing data only |
| Buyer orders | `POST /v1/orders` (shipped TC.1 — requires `Idempotency-Key`; reserves stock with a conditional UPDATE and inserts the order, money snapshots, cancel-policy snapshot and 10-minute expiry in one transaction; TC.3.4: the service generates the order id and schedules the delayed `expire_reservation` job before the insert — a queue failure creates no order; replay-safe idempotency), `GET /v1/orders` (shipped TC.1 — keyset cursor), `GET /v1/orders/{id}` (shipped TC.1), `POST /v1/orders/{id}/checkout` (shipped TC.3 — payment-pending orders only, else 409 `ORDER_NOT_PAYABLE`; Idempotency-Key required; returns the fake provider's intent id), `POST /v1/orders/{id}/pay` (shipped TC.3 — buyer-picked success/failure outcome simulated against the fake provider; 204 on simulation; settlement happens through provider events, never browser input), `POST /v1/orders/{id}/cancel`, `POST /v1/orders/{id}/cases`, `GET /v1/orders/{id}/collection-code` | Signed-in owner |
| Seller | A-08 (shipped): `POST /v1/seller/application` (create the draft application — one per user, duplicate → 409 `SELLER_ACCOUNT_EXISTS`, taken ABN → 409 `SELLER_ABN_TAKEN`; the `users` row is ensured in the same transaction), `GET /v1/seller/application` (any status), `PUT /v1/seller/application` (edit while draft/rejected; locked otherwise → 409 `SELLER_APPLICATION_LOCKED`), `POST /v1/seller/application/submit` (draft/rejected → pending; anything else → 400 `INVALID_SELLER_STATUS_TRANSITION`); profile/document submission; pickup-point proposals and linked-point view (shipped — `POST/GET /v1/seller/pickup-points`); TB.4 (shipped): `GET/PUT /v1/seller/profile` (seller-editable fields only; the D-LC cancellation policy returns read-only — founder-set, F-1), `POST /v1/seller/uploads/photos` (raw image body, jpeg/png/webp ≤10 MB; TB.7: server-side decode/pixel checks + rotate→resize to 1600 px longest edge→re-encode JPEG q80 with EXIF/GPS stripped; undecodable, non-photo or <400 px inputs → 400 `INVALID_PHOTO`), `POST/GET /v1/seller/listings`, `PUT /v1/seller/listings/{id}` (draft-only edits), `POST /v1/seller/listings/{id}/publish|close|cancel`; TB.5 (shipped): `POST /v1/seller/uploads/documents` (raw body, pdf/jpeg/png ≤10 MB, magic-byte sniffed so the content must really be the declared format — mismatch → 400 `INVALID_DOCUMENT` → `{key, mime, sizeBytes, checksum}`), `POST/GET /v1/seller/documents` (two-step document record submission + list with valid/expiring/expired classification), `GET /v1/seller/eligibility` (readiness); the document and upload routes resolve the caller's linked seller account first, any status (no account → 404 `NOT_FOUND` — the seller role alone is not enough), so draft applicants can attach evidence before approval (A-08); publish now enforces the eligibility gate — a blocked draft gets 400 `PUBLISH_BLOCKED` with per-blocker details (`seller_not_approved`, `document_missing`/`document_expired` per required kind, `species_not_permitted`, `pickup_point_not_linked`, `pickup_point_not_approved`); bad document uploads → 400 `INVALID_DOCUMENT`; `is_share` exists in the schema but is never accepted from clients (share is post-pilot, D-02); `GET /v1/seller/orders`; `GET /v1/seller/orders/export.csv` (own orders only, §1.10 fields — pilot-deferred, D-DOCKET); `POST /v1/seller/orders/{id}/ready`; `POST /v1/seller/orders/{id}/scan` (QR or fallback); seller cancel; no-show report | Application routes: any signed-in user. Everything else: approved seller owner; own data only |
| Founder admin | TB.2 (shipped): `GET /v1/admin/sellers`, `GET /v1/admin/sellers/{id}`, `POST /v1/admin/sellers/{id}/approve|reject|pause|resume` (keyset-cursor list, reason on reject/pause), `POST /v1/admin/sellers/{id}/cancellation-policy` (F-1: founder override of the D-LC cutoff 0–72 h / penalty A$0–A$50, bounds enforced by schema, audited with before/after, conditional update → 409 `SELLER_POLICY_CONFLICT` on concurrent change; applies to future orders only), `GET /v1/admin/sellers/{id}/documents/{documentId}/view` (302 to a 5-minute signed URL, `Cache-Control: no-store`; audited `seller_document_viewed`; 404 unless the seller owns the document). TB.3 (shipped): `GET /v1/admin/pickup-points`, `GET /v1/admin/pickup-points/{id}`, `POST /v1/admin/pickup-points/{id}/approve|deactivate|link` (approve records permission evidence and auto-links the proposer; link attaches further sellers to an approved point). TB.4 (shipped): `GET/POST /v1/admin/species`, `PUT /v1/admin/species/{id}` (audited create/update with before/after snapshots; name conflicts → `SPECIES_EXISTS` 409). Later stages: order/case queues; refund/resolution; kill switch; reconcile/export | Founder allow-list; audited (MFA deferred for the pilot — D-08) |
| Webhooks | `POST /webhooks/stripe` | Signature verified; idempotent; raw body |

Future (defined now, built post-pilot): weekly share first release — `POST /v1/sellers/{id}/follow`, `DELETE /v1/sellers/{id}/follow`, `GET /v1/seller/followers` (notify-only; requires `shares_enabled`); auto-order upgrade — `POST /v1/subscriptions`, `GET /v1/subscriptions`, `GET /v1/subscriptions/{id}`, `POST /v1/subscriptions/{id}/pause`, `POST /v1/subscriptions/{id}/cancel` (requires `subscriptions_enabled`); delivery (P1/P2) — `GET /v1/orders/{id}/delivery-quote`, `POST /v1/orders/{id}/delivery-zone`, admin dispatch actions, `POST /webhooks/dispatch`.

## 9. Integration adapters and contracts

All external calls sit behind interfaces. Services never import provider SDKs directly.

- `PaymentProvider`: `createPaymentIntent(order, idempotencyKey)`, `createOffSessionCharge(order, paymentMethodRef, idempotencyKey)` (subscriptions), `refund(intentRef, amountCents, idempotencyKey)`, `createTransfer(order, amountCents)`, `getPaymentState(intentRef)`, `verifyWebhook(rawBody, signature)`, `normalizeWebhook(event)`. Stage C shipped surface: `createPaymentIntent`, `simulatePayment`, `getPaymentState`, `onEvent` (subscription to normalized events).
  - `FakePaymentProvider` (Stage C only, shipped TC.3): DB-backed — checkout creates a pending row with a deterministic id `fake_<hex(sha256(idempotency key))>` and replays the same key; `POST /v1/orders/{id}/pay` simulates a buyer-picked success/failure and emits normalized events synchronously to listeners so a failure fails the request (fail-closed); only provider events settle orders and payments — never browser input.
  - `StripePaymentProvider` (Stage D+): implemented only against current official Stripe docs (Q1/Q3/V-WALLET first). Card data never touches our servers; Stripe-hosted UI collection.
- `IdentityProvider`: `verifySession(token) → { userId, email }` — `ClerkIdentityProvider` (TA.1b): `verifyToken` with `secretKey` + `authorizedParties` (CSRF protection); any verification failure maps to `UNAUTHORIZED` (fail-closed); email taken from the session claims when present, otherwise fetched via `users.getUser(userId).primaryEmailAddress`. Requires `CLERK_SECRET_KEY` + `CLERK_AUTHORIZED_PARTIES`; the API refuses to start without them. `FakeIdentityProvider` (Stage A local dev/tests only): in-memory, deterministic tokens (prefix `fake_`, e.g. `fake_buyer_alice`, `fake_founder_zee`); invalid tokens reject with `UNAUTHORIZED`. `IDENTITY_PROVIDER=fake` refuses to start in production (fail-closed).
- `StorageProvider`: `putObject(key, bytes, mime)`, `signedGetUrl(key, ttlSeconds)`, `delete(key)`, `headObject(key) → { mime, sizeBytes, checksum }` — S3-compatible (Railway Bucket); the real adapter stores the upload checksum as object metadata so `headObject` can echo it. Random object keys; short-lived signed URLs; seller documents never public. TB.7 ships the V-PHOTO pipeline on top of it: `PhotoProcessingService` (sharp — V-SHARP evidence) decodes and validates (format, 400 px minimum), applies EXIF orientation to the pixels, resizes to at most 1600 px longest edge without upscaling, re-encodes JPEG quality 80 (metadata/EXIF/GPS stripped by sharp by default) and stores the processed bytes under a random `listings/{uuid}.jpg` key; `GET /v1/listings/{id}/photo` returns a 302 to `signedGetUrl(key, 900)` with `Cache-Control: private, max-age=300`. Seller documents store under random `seller-docs/{uuid}.{ext}` keys after magic-byte sniffing (`sniffDocumentMime` in domain — the declared MIME must match the bytes); the founder view route signs 300-second URLs. Recording a document re-verifies the client's mime/size/checksum against the stored object via `headObject` before the row exists (A-10), and the record schema only accepts the v4-UUID key shape the upload route issues. B-01 ships the real adapter: `S3StorageProvider` wraps `@aws-sdk/client-s3` + `@aws-sdk/s3-request-presigner` (V-BUCKET evidence) against the Railway Bucket — virtual-hosted style, base endpoint only (`BUCKET_ENDPOINT`, V-BUCKET), sha256 checksum stored as object metadata at `putObject` and echoed by `headObject` (objects without it fail closed as unverifiable). `STORAGE_PROVIDER=s3` requires the five `BUCKET_*` variables (enforced by the env schema); `STORAGE_PROVIDER=fake` is the in-memory `FakeStorageProvider` (local dev/tests). Production refuses to start unless `STORAGE_PROVIDER` is set explicitly (`s3`, or `fake` as a deliberate opt-in — A-04). The real-bucket round-trip integration test self-gates on the five `BUCKET_*` variables in the local `.env` and never runs in CI.
- `EmailProvider`: `send(template, to, payload)` — called only from the notification outbox. Provider per V-EMAIL.
- `DispatchProvider` (defined now, implemented P2): `createQuote(order)`, `dispatch(task)`, `getTaskState(ref)`, `verifyWebhook(raw, sig)`, `normalizeWebhook(event)`. The `seller_run` method is not a provider — the fisher records states manually in-app.

**Verification log (`docs/VERIFY-LOG.md`):** before any adapter code is written, append an entry with the date, official documentation URLs, and the quoted key facts (endpoints, payload shapes, fee numbers, limits). No integration code without a log entry. Re-verify at every stage gate. This is the single most important anti-hallucination mechanism.

## 10. Jobs

| Job | Schedule | Safety rule |
|---|---|---|
| `expire_reservations` | Every minute | Conditional status change; idempotent. Shipped TC.1.4: the apps/worker pg-boss job runs the shared `OrderRepository.expireExpiredReservations` sweep every minute (UTC), stock return guarded by `LEAST(total, available + reserved)`; retries 3× with 30 s backoff and dead-letters to `expire_reservations_dl`. TC.2: each expired order also gets one system `order_events` row (`status_changed`, null actor) in the same transaction — a rerun skips both the update and the event, so events are never duplicated. TC.3.4: the sweep also cancels pending payments for the expired orders in the same transaction, and doubles as the safety net for the per-order job below. |
| `expire_reservation` | Delayed per order (pg-boss `send` with `startAfter`, no cron) | Shipped TC.3.4: the API's `PgBossJobQueue` sends one job at order creation with `startAfter = max(1 s, ceil(expires_at − now))` — the order id is generated by the service and the job is scheduled before the insert, so a queue failure creates no order and a job for a missing order no-ops. The worker consumes it (no cron) into `OrderRepository.expireReservation(orderId, now)`: the deadline pin `reservation_expires_at <= now` makes early or duplicated deliveries no-ops; on expiry the order flips payment_pending→expired, stock returns once (LEAST guard), pending payments are cancelled and one system `order_events` row is appended — all in one transaction. Malformed payloads are skipped (the sweep covers them). Queue policy is shared with the worker via `EXPIRE_RESERVATION_QUEUE_OPTIONS` (retries 3×, 30 s backoff, dead-letter `expire_reservation_dl`), and the API creates the queue at boot because pg-boss 12 requires the row before `send`. |
| `close_listings` | Every minute | Close sold-out/expired-window/closed listings |
| `settle_orders` | Sweep every 5 minutes | Eligible orders only; one transfer per order |
| `send_notifications` | Continuous | Outbox; dedupe; retry |
| `document_expiry` | Daily | Alert 30 days before `valid_until`; block new listings after expiry |
| `reconcile_stripe` | Daily | Read-only compare; alert mismatches |
| `case_queue_reminder` | Daily | Remind founders; never auto-resolve |
| `stale_paid_orders` | Daily | Alert after pickup end + 30 min, no scan, no case; never auto-refund (D-STALE) |
| `gst_threshold_reminder` | Monthly | Remind; never auto-register/toggle GST |

Every job is idempotent, retries with backoff, and alerts on exhausted retries.

Post-pilot jobs (built with their features): share-listing publish → follower notifications reuses the pilot notification job; the auto-order upgrade adds `subscription_cycles` (daily generation per §6.2, honoring the kill switch and `subscriptions_enabled`, skipping without charge when no share listing or insufficient stock); delivery-related sweeps.

## 11. Testing strategy

- Integration tests use real Postgres (Docker) and the fake providers — never a mocked database. The fake payment adapter is the explicit provider-behavior fake.
- Table-driven transition tests for every allowed and forbidden transition of the order, subscription, cycle and delivery machines.
- Money property tests per §7; concurrency test (parallel last-stock orders, 100 runs, no oversell).
- Webhook tests use **recorded fixtures**: real test-mode provider payloads, captured and sanitized — never shapes invented from memory. Duplicate, out-of-order and replayed events cause no duplicate effects.
- Authorization/ownership matrix tests for every endpoint (other buyer, other seller, admin).
- Coverage floors: domain 90%, services 80%. Do not change a test merely to make code pass unless the behavior change is explained.
- One minimal Playwright smoke: buyer purchase → fake pay → seller scan → collected → transfer. Runs in CI.

## 12. Anti-hallucination and AI-quality guardrails

Purpose: prevent the known failure modes of AI-generated code. These rules are mandatory for every task.

1. **Contract-first:** Zod schemas in `packages/contracts` are written before handlers; OpenAPI is generated from them and TypeScript types derive from the schemas (`z.infer`). Code compiles against those schema-derived types, never guesses. (Stage 1 exposes the spec in-memory via the swagger decorator; an HTTP endpoint arrives with `@fastify/swagger-ui` in a later stage.)
2. **Verify-before-build:** no provider API, fee, law or tax fact is coded from memory. Every integration task starts with a `docs/VERIFY-LOG.md` entry (URLs, date, quoted facts). Provider specifics may only be referenced through §9 interfaces.
3. **Recorded fixtures only:** webhook/event payload shapes come from captured real payloads or verify-log quotes, never from model memory.
4. **Schema = this document:** DDL must match §5 exactly. A schema change is a document change — the PR updates this design first. Migrations are forward-only; CI runs migrations on an empty database.
5. **Money and time code lives in pure domain functions** with property tests (§7). No arithmetic in routes, services or UI.
6. **State changes only via the transition service** (§6); cases never become order statuses.
7. **Deny by default** on auth; ownership matrix tests (§11).
8. No `any`, no floating promises, no empty catch, no TODO without issue ID, no console logging, no placeholder data outside tests (roadmap §2.4.1).
9. **Small vertical slices:** one task per PR, ≤400 changed lines (excluding lockfiles/migrations/generated files). Every PR reports: files changed, acceptance evidence, deviations, unresolved IDs.
10. **Stop-and-report:** conflicting requirements or missing decisions (Q/V/D IDs) stop the task and are reported to Zeyada. Business rules are never guessed.
11. **Version discipline:** exact pinned versions; no package released in the last 14 days; read the installed `node_modules` types before using an API (roadmap §2.4.8).
12. **Human approval gates:** every PR and every stage gate requires Zeyada's approval. The AI never self-approves decisions, purchases, accounts or go-live actions.
13. **CI gates:** frozen-lockfile install, typecheck, lint, unit+integration tests, build, migrations on empty DB, dependency audit (fail on high), secret scan.

Known failure mode → countermeasure map (extends roadmap §2.15):

| Failure mode | Countermeasure |
|---|---|
| Invented API shapes or versions | verify-log, recorded fixtures, pinned versions |
| Schema drift from the design | §5 is the single source; schema change = doc change in same PR |
| Silent scope creep | Decision register (§2) boundary; L-decisions need ADR + Zeyada |
| Money math drift (floats, recomputed totals) | §7 pure functions + property tests; snapshots |
| Missing authorization | deny-by-default + matrix tests per endpoint |
| Provider behavior rot over time | re-verify at stage gates; reconcile jobs alert |

## 13. Stage plan (revised for pilot-essential scope)

Stages S0-SF from the roadmap stand, with these changes:

- **Stage 0:** adds this design document, the decision register, and `docs/VERIFY-LOG.md` as gate evidence. Stack remains L10.
- **Stages C and D:** follow the roadmap unchanged — no subscription work in the pilot (D-02).
- **Stages E/F:** unchanged.
- **Post-pilot:** **Stage G** = P1 fisher-run delivery (delivery zones/tasks, address snapshot, drop-off scan) plus the weekly share module per D-02b/D-02c once D-MET results exist, then P2 third-party dispatch after V-DISPATCH; **Stage H** = P3 back-office (docket PDF + retention, GST turnover report, payout statements, catch log).

Explicit pilot deferrals (do not build before Stage F): delivery of any kind, docket PDF generation, platform catch-alert automation (manual founder broadcast per tracker), k6 load test (stays in Stage F), anything in roadmap §1.7 not reopened by the decision register.

## 14. Environments and secrets

- Local: Docker Compose Postgres; `.env` from committed `.env.example`; fake providers only; no real credentials in the repo.
- Staging/Production: Railway secret stores; environment variables validated at startup; the app fails closed on missing configuration. Secrets never logged. Webhook signing secrets are separate per environment.

## 15. Open items

All Q/V/D items from roadmap §2.11 remain in force with their owners and due gates. New items introduced by this design:

| ID | Item | Owner | Due |
|---|---|---|---|
| V-DISPATCH | Verify dispatch provider terms, food-transport compliance and per-order cost for raw seafood | Zeyada | Before Stage G (P2) |

## 16. Roles and how we work

- **Zeyada (CEO):** product decisions, PR review, staging testing, stage-gate sign-off, vendor verifications (V-* items), account creation, domain purchase (pending ABN), in-app founder actions during the pilot.
- **AI engineer (Qoder):** all code, tests, migrations, documentation and evidence; one task at a time; reports deviations and unresolved IDs; never self-approves.
- **Abdel/Tamer (human-only):** company/legal/insurance/GST answers (Q1, Q2, Q4, Q5, Q7), fisher recruitment and checks, pickup permissions, docket verification (V-DOCKET).

Human-only tasks are never delegated to the AI: opening accounts, accepting legal or financial commitments, vendor purchases, founder approvals inside the app, domain purchase, running the pilot, or anything requiring a human identity. The AI drafts inputs and options; humans decide and act.
