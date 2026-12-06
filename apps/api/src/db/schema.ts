import type {
  CaseStatus,
  CaseType,
  ListingStatus,
  OrderEventKind,
  OrderStatus,
  PaymentMethod,
  PaymentProvider,
  PaymentStatus,
  PickupPointStatus,
  SellerDocumentKind,
  SellerPrimaryMethod,
  SellerStatus,
} from '@justfishd/domain';
import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

// Value arrays must mirror @justfishd/domain (compile-checked via satisfies);
// pgEnum needs literal tuples at runtime, so they live here.
const SELLER_STATUSES = [
  'draft',
  'pending',
  'approved',
  'rejected',
  'paused',
] as const satisfies readonly SellerStatus[];
const SELLER_PRIMARY_METHODS = [
  'line',
  'net',
  'other',
] as const satisfies readonly SellerPrimaryMethod[];
const SELLER_DOCUMENT_KINDS = [
  'fishing_authority',
  'fisher_licence',
  'safe_food_accreditation',
  'pickup_permission',
] as const satisfies readonly SellerDocumentKind[];
const PICKUP_POINT_STATUSES = [
  'proposed',
  'approved',
  'inactive',
] as const satisfies readonly PickupPointStatus[];
const LISTING_STATUSES = [
  'draft',
  'published',
  'closed',
  'cancelled',
] as const satisfies readonly ListingStatus[];
const ORDER_STATUSES = [
  'payment_pending',
  'expired',
  'paid',
  'ready',
  'collected',
  'transfer_pending',
  'transferred',
  'cancelled',
  'refunded',
] as const satisfies readonly OrderStatus[];
const ORDER_EVENT_KINDS = [
  'status_changed',
  'cancelled',
  'no_show_reported',
  'handover',
] as const satisfies readonly OrderEventKind[];
const CASE_TYPES = [
  'buyer_issue',
  'seller_no_show',
  'buyer_no_show',
  'stripe_dispute',
] as const satisfies readonly CaseType[];
const CASE_STATUSES = ['open', 'resolved'] as const satisfies readonly CaseStatus[];
const PAYMENT_STATUSES = [
  'pending',
  'succeeded',
  'failed',
  'cancelled',
  'requires_review',
] as const satisfies readonly PaymentStatus[];
const PAYMENT_PROVIDERS = ['fake', 'stripe'] as const satisfies readonly PaymentProvider[];
const PAYMENT_METHODS = [
  'card',
  'apple_pay',
  'google_pay',
] as const satisfies readonly PaymentMethod[];
const DELIVERY_METHODS = ['pickup'] as const;

export const userStatus = pgEnum('user_status', ['active', 'paused']);
export const sellerStatus = pgEnum('seller_status', SELLER_STATUSES);
export const sellerPrimaryMethod = pgEnum('seller_primary_method', SELLER_PRIMARY_METHODS);
export const sellerDocumentKind = pgEnum('seller_document_kind', SELLER_DOCUMENT_KINDS);
export const pickupPointStatus = pgEnum('pickup_point_status', PICKUP_POINT_STATUSES);
export const listingStatus = pgEnum('listing_status', LISTING_STATUSES);
export const orderStatus = pgEnum('order_status', ORDER_STATUSES);
export const orderEventKind = pgEnum('order_event_kind', ORDER_EVENT_KINDS);
export const caseType = pgEnum('case_type', CASE_TYPES);
export const caseStatus = pgEnum('case_status', CASE_STATUSES);
export const paymentStatus = pgEnum('payment_status', PAYMENT_STATUSES);
export const paymentProvider = pgEnum('payment_provider', PAYMENT_PROVIDERS);
export const paymentMethod = pgEnum('payment_method', PAYMENT_METHODS);
export const deliveryMethod = pgEnum('delivery_method', DELIVERY_METHODS);

export const users = pgTable('users', {
  id: uuid('id').defaultRandom().primaryKey(),
  authSubject: text('auth_subject').notNull().unique(),
  email: text('email').notNull(),
  displayName: text('display_name').notNull(),
  status: userStatus('status').notNull().default('active'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const sellerAccounts = pgTable(
  'seller_accounts',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    abn: text('abn').notNull().unique(),
    legalName: text('legal_name').notNull(),
    tradingName: text('trading_name'),
    displayName: text('display_name').notNull(),
    boatName: text('boat_name'),
    port: text('port'),
    primaryMethod: sellerPrimaryMethod('primary_method').notNull(),
    bio: text('bio'),
    status: sellerStatus('status').notNull().default('draft'),
    stripeAccountId: text('stripe_account_id'),
    payoutEnabled: boolean('payout_enabled').notNull().default(false),
    approvedAt: timestamp('approved_at', { withTimezone: true }),
    approvedBy: text('approved_by'),
    // D-LC: platform default 24 h / A$10, seller override within 0–72 h / A$0–A$50.
    cancelCutoffHours: integer('cancel_cutoff_hours').notNull().default(24),
    cancelPenaltyCents: bigint('cancel_penalty_cents', { mode: 'bigint' })
      .notNull()
      // Raw SQL default: drizzle-kit cannot serialize a BigInt literal default.
      .default(sql`1000`),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check(
      'seller_accounts_cancel_cutoff_hours_bounds',
      sql`${table.cancelCutoffHours} >= 0 AND ${table.cancelCutoffHours} <= 72`,
    ),
    check(
      'seller_accounts_cancel_penalty_cents_bounds',
      sql`${table.cancelPenaltyCents} >= 0 AND ${table.cancelPenaltyCents} <= 5000`,
    ),
  ],
);

export const sellerMembers = pgTable(
  'seller_members',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    sellerAccountId: uuid('seller_account_id')
      .notNull()
      .references(() => sellerAccounts.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('seller_members_user_id_idx').on(table.userId),
    index('seller_members_seller_account_id_idx').on(table.sellerAccountId),
    uniqueIndex('seller_members_user_seller_unique').on(table.userId, table.sellerAccountId),
  ],
);

export const vessels = pgTable(
  'vessels',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    sellerAccountId: uuid('seller_account_id')
      .notNull()
      .references(() => sellerAccounts.id),
    name: text('name').notNull(),
    boatMark: text('boat_mark').notNull(),
    licence: text('licence').notNull(),
    permittedSymbols: text('permitted_symbols').array().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('vessels_seller_account_id_idx').on(table.sellerAccountId),
    uniqueIndex('vessels_seller_boat_mark_unique').on(table.sellerAccountId, table.boatMark),
    check('vessels_permitted_symbols_not_empty', sql`cardinality(${table.permittedSymbols}) > 0`),
  ],
);

export const sellerDocuments = pgTable(
  'seller_documents',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    sellerAccountId: uuid('seller_account_id')
      .notNull()
      .references(() => sellerAccounts.id),
    vesselId: uuid('vessel_id').references(() => vessels.id),
    kind: sellerDocumentKind('kind').notNull(),
    storageKey: text('storage_key').notNull(),
    mime: text('mime').notNull(),
    sizeBytes: integer('size_bytes').notNull(),
    checksum: text('checksum').notNull(),
    validUntil: timestamp('valid_until', { withTimezone: true }).notNull(),
    uploadedBy: text('uploaded_by').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('seller_documents_seller_account_id_idx').on(table.sellerAccountId),
    index('seller_documents_vessel_id_idx').on(table.vesselId),
    check('seller_documents_size_bytes_non_negative', sql`${table.sizeBytes} >= 0`),
  ],
);

export const pickupPoints = pgTable(
  'pickup_points',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    name: text('name').notNull(),
    address: text('address').notNull(),
    status: pickupPointStatus('status').notNull().default('proposed'),
    proposedBySellerAccountId: uuid('proposed_by_seller_account_id')
      .notNull()
      .references(() => sellerAccounts.id),
    // Founder-recorded permission evidence (TB.3), set on approval.
    permissionEvidence: text('permission_evidence'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('pickup_points_proposed_by_seller_account_id_idx').on(table.proposedBySellerAccountId),
    check('pickup_points_name_bounds', sql`char_length(${table.name}) BETWEEN 1 AND 120`),
    check('pickup_points_address_bounds', sql`char_length(${table.address}) BETWEEN 1 AND 240`),
    check(
      'pickup_points_permission_evidence_bounds',
      sql`${table.permissionEvidence} IS NULL OR char_length(${table.permissionEvidence}) <= 1000`,
    ),
  ],
);

export const sellerPickupPoints = pgTable(
  'seller_pickup_points',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    sellerAccountId: uuid('seller_account_id')
      .notNull()
      .references(() => sellerAccounts.id),
    pickupPointId: uuid('pickup_point_id')
      .notNull()
      .references(() => pickupPoints.id),
    permissionConfirmedAt: timestamp('permission_confirmed_at', { withTimezone: true }).notNull(),
    confirmedBy: text('confirmed_by').notNull(),
    evidenceNote: text('evidence_note'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('seller_pickup_points_seller_account_id_idx').on(table.sellerAccountId),
    index('seller_pickup_points_pickup_point_id_idx').on(table.pickupPointId),
    uniqueIndex('seller_pickup_points_seller_point_unique').on(
      table.sellerAccountId,
      table.pickupPointId,
    ),
    check(
      'seller_pickup_points_evidence_note_bounds',
      sql`${table.evidenceNote} IS NULL OR char_length(${table.evidenceNote}) <= 1000`,
    ),
  ],
);

export const species = pgTable(
  'species',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    name: text('name').notNull(),
    active: boolean('active').notNull(),
    // Fishery symbol from the vessel permitted-symbol list (TB.5 publish
    // gate). Null until the founder records it; null never passes the gate.
    symbol: text('symbol'),
    handlingNote: text('handling_note'),
    cookingTip: text('cooking_tip'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('species_name_unique').on(table.name),
    check('species_name_bounds', sql`char_length(${table.name}) BETWEEN 1 AND 120`),
    check(
      'species_symbol_bounds',
      sql`${table.symbol} IS NULL OR char_length(${table.symbol}) BETWEEN 1 AND 8`,
    ),
    check(
      'species_handling_note_bounds',
      sql`${table.handlingNote} IS NULL OR char_length(${table.handlingNote}) <= 280`,
    ),
    check(
      'species_cooking_tip_bounds',
      sql`${table.cookingTip} IS NULL OR char_length(${table.cookingTip}) <= 280`,
    ),
  ],
);

// §5.1. Display columns are snapshots taken at creation so published
// catalogues keep showing what the buyer saw; delivery_zone_id is defined
// now (P1) but has no FK until the delivery_zones table ships.
export const listings = pgTable(
  'listings',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    sellerAccountId: uuid('seller_account_id')
      .notNull()
      .references(() => sellerAccounts.id),
    vesselId: uuid('vessel_id')
      .notNull()
      .references(() => vessels.id),
    speciesId: uuid('species_id')
      .notNull()
      .references(() => species.id),
    pickupPointId: uuid('pickup_point_id')
      .notNull()
      .references(() => pickupPoints.id),
    status: listingStatus('status').notNull().default('draft'),
    totalGrams: integer('total_grams').notNull(),
    availableGrams: integer('available_grams').notNull(),
    minGrams: integer('min_grams').notNull(),
    pricePerKgCents: bigint('price_per_kg_cents', { mode: 'bigint' }).notNull(),
    caughtAt: timestamp('caught_at', { withTimezone: true }).notNull(),
    method: sellerPrimaryMethod('method').notNull(),
    port: text('port'),
    area: text('area').notNull(),
    sizeNote: text('size_note'),
    photoKey: text('photo_key').notNull(),
    pickupWindowStart: timestamp('pickup_window_start', { withTimezone: true }).notNull(),
    pickupWindowEnd: timestamp('pickup_window_end', { withTimezone: true }).notNull(),
    displaySellerName: text('display_seller_name').notNull(),
    displayBoatName: text('display_boat_name'),
    displayVesselName: text('display_vessel_name').notNull(),
    displayBoatMark: text('display_boat_mark').notNull(),
    displaySpeciesName: text('display_species_name').notNull(),
    displayPickupPointName: text('display_pickup_point_name').notNull(),
    displayPickupPointAddress: text('display_pickup_point_address').notNull(),
    // Pilot-excluded (D-02b); post-pilot share listings allow a null species
    // when set. Never accepted from clients.
    isShare: boolean('is_share').notNull().default(false),
    deliveryZoneId: uuid('delivery_zone_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('listings_seller_account_id_idx').on(table.sellerAccountId),
    index('listings_public_feed_idx').on(table.status, table.createdAt, table.id),
    check(
      'listings_total_grams_bounds',
      sql`${table.totalGrams} >= 100 AND ${table.totalGrams} % 100 = 0`,
    ),
    check(
      'listings_available_grams_bounds',
      sql`${table.availableGrams} >= 0 AND ${table.availableGrams} <= ${table.totalGrams}`,
    ),
    check(
      'listings_min_grams_bounds',
      sql`${table.minGrams} >= 100 AND ${table.minGrams} % 100 = 0 AND ${table.minGrams} <= ${table.totalGrams}`,
    ),
    check('listings_price_bounds', sql`${table.pricePerKgCents} > 0`),
    check(
      'listings_size_note_bounds',
      sql`${table.sizeNote} IS NULL OR char_length(${table.sizeNote}) <= 60`,
    ),
    check('listings_area_bounds', sql`char_length(${table.area}) BETWEEN 1 AND 120`),
    check(
      'listings_port_bounds',
      sql`${table.port} IS NULL OR char_length(${table.port}) BETWEEN 1 AND 120`,
    ),
    check('listings_photo_key_bounds', sql`char_length(${table.photoKey}) BETWEEN 1 AND 200`),
    check(
      'listings_pickup_window_bounds',
      sql`${table.pickupWindowEnd} > ${table.pickupWindowStart}`,
    ),
    check('listings_species_or_share', sql`${table.speciesId} IS NOT NULL OR ${table.isShare}`),
  ],
);

// §5.1: all totals are snapshotted once at creation and never recomputed.
// Cancel policy is snapshotted too (D-LC: per-seller overrides apply to
// future orders only). Later transition columns exist per the pilot design.
export const orders = pgTable(
  'orders',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    buyerUserId: uuid('buyer_user_id')
      .notNull()
      .references(() => users.id),
    listingId: uuid('listing_id')
      .notNull()
      .references(() => listings.id),
    sellerAccountId: uuid('seller_account_id')
      .notNull()
      .references(() => sellerAccounts.id),
    status: orderStatus('status').notNull().default('payment_pending'),
    grams: integer('grams').notNull(),
    itemTotalCents: bigint('item_total_cents', { mode: 'bigint' }).notNull(),
    commissionCents: bigint('commission_cents', { mode: 'bigint' }).notNull(),
    totalCents: bigint('total_cents', { mode: 'bigint' }).notNull(),
    deliveryMethod: deliveryMethod('delivery_method').notNull().default('pickup'),
    deliveryFeeCents: bigint('delivery_fee_cents', { mode: 'bigint' })
      .notNull()
      .default(sql`0`),
    deliveryAddress: jsonb('delivery_address'),
    reservationExpiresAt: timestamp('reservation_expires_at', {
      withTimezone: true,
    }).notNull(),
    cancelCutoffHours: integer('cancel_cutoff_hours').notNull(),
    cancelPenaltyCents: bigint('cancel_penalty_cents', { mode: 'bigint' }).notNull(),
    cancelReason: text('cancel_reason'),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
    cancelledBy: text('cancelled_by'),
    noShowAt: timestamp('no_show_at', { withTimezone: true }),
    noShowReason: text('no_show_reason'),
    handoverAcceptedAt: timestamp('handover_accepted_at', { withTimezone: true }),
    collectedAt: timestamp('collected_at', { withTimezone: true }),
    collectedBy: text('collected_by'),
    issueWindowEnd: timestamp('issue_window_end', { withTimezone: true }),
    onHold: boolean('on_hold').notNull().default(false),
    holdReason: text('hold_reason'),
    refundedCents: bigint('refunded_cents', { mode: 'bigint' }),
    idempotencyKey: text('idempotency_key').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('orders_buyer_idempotency_key_idx').on(table.buyerUserId, table.idempotencyKey),
    index('orders_buyer_user_id_idx').on(table.buyerUserId),
    index('orders_seller_account_id_idx').on(table.sellerAccountId),
    index('orders_status_expiry_idx').on(table.status, table.reservationExpiresAt),
    check('orders_grams_bounds', sql`${table.grams} >= 100 AND ${table.grams} % 100 = 0`),
    check('orders_item_total_bounds', sql`${table.itemTotalCents} >= 0`),
    check(
      'orders_commission_bounds',
      sql`${table.commissionCents} >= 0 AND ${table.commissionCents} <= ${table.itemTotalCents}`,
    ),
    check(
      'orders_total_bounds',
      sql`${table.totalCents} = ${table.itemTotalCents} + ${table.deliveryFeeCents}`,
    ),
    check('orders_delivery_fee_bounds', sql`${table.deliveryFeeCents} >= 0`),
    check(
      'orders_cancel_cutoff_bounds',
      sql`${table.cancelCutoffHours} >= 0 AND ${table.cancelCutoffHours} <= 72`,
    ),
    check(
      'orders_cancel_penalty_bounds',
      sql`${table.cancelPenaltyCents} >= 0 AND ${table.cancelPenaltyCents} <= 5000`,
    ),
  ],
);

// §5.1: one row per payment intent (T2). Provider events — never browser
// input — move status; a mismatch against the order snapshot parks the row
// as requires_review for founder review (quarantine). The partial unique
// index enforces at most one succeeded payment per order; card details and
// seller identity documents never reach JustFishd servers (Stripe handles
// both from Stage D; the Stage C fake provider holds nothing sensitive).
export const payments = pgTable(
  'payments',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    orderId: uuid('order_id')
      .notNull()
      .references(() => orders.id),
    provider: paymentProvider('provider').notNull(),
    // Provider-scoped intent id (fake_<uuid> in Stage C; Stripe pi_/ch_ ids
    // from Stage D). Charge ids arrive with the TD.4 webhook reconciliation.
    providerIntentId: text('provider_intent_id').notNull(),
    amountCents: bigint('amount_cents', { mode: 'bigint' }).notNull(),
    currency: text('currency').notNull(),
    method: paymentMethod('method'),
    status: paymentStatus('status').notNull().default('pending'),
    failureCode: text('failure_code'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('payments_provider_intent_id_unique').on(table.providerIntentId),
    index('payments_order_id_idx').on(table.orderId),
    index('payments_status_idx').on(table.status),
    check('payments_amount_bounds', sql`${table.amountCents} >= 0`),
    check('payments_currency_check', sql`${table.currency} = 'aud'`),
    check(
      'payments_failure_code_bounds',
      sql`${table.failureCode} IS NULL OR char_length(${table.failureCode}) BETWEEN 1 AND 60`,
    ),
    uniqueIndex('payments_one_succeeded_per_order')
      .on(table.orderId)
      .where(sql`${table.status} = 'succeeded'`),
    // At most one active intent per order: checkout replay returns the
    // existing pending row instead of minting a second intent, and a failed
    // payment leaves room for a fresh retry intent.
    uniqueIndex('payments_one_pending_per_order')
      .on(table.orderId)
      .where(sql`${table.status} = 'pending'`),
  ],
);

// §5.1: effective-dated platform settings. The migration seeds the pilot
// row (1000 bps commission, A$0 buyer fee, 10-minute reservations, no kill
// switch); founder edits come with the admin settings routes in Stage C.
export const platformSettings = pgTable(
  'platform_settings',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    commissionBps: integer('commission_bps').notNull(),
    buyerFeeCents: bigint('buyer_fee_cents', { mode: 'bigint' })
      .notNull()
      .default(sql`0`),
    reservationMinutes: integer('reservation_minutes').notNull(),
    killSwitch: boolean('kill_switch').notNull().default(false),
    effectiveFrom: timestamp('effective_from', { withTimezone: true }).notNull().defaultNow(),
    effectiveTo: timestamp('effective_to', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check(
      'platform_settings_commission_bounds',
      sql`${table.commissionBps} >= 0 AND ${table.commissionBps} <= 10000`,
    ),
    check(
      'platform_settings_reservation_minutes_bounds',
      sql`${table.reservationMinutes} >= 1 AND ${table.reservationMinutes} <= 60`,
    ),
    check('platform_settings_buyer_fee_bounds', sql`${table.buyerFeeCents} >= 0`),
  ],
);

// Append-only (no update/delete paths in code); `target` records the route
// the actor tried to reach (D-08 audit of founder access attempts).
export const auditLog = pgTable(
  'audit_log',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    actorId: text('actor_id').notNull(),
    actorEmail: text('actor_email').notNull(),
    role: text('role').notNull(),
    action: text('action').notNull(),
    target: text('target').notNull(),
    entityType: text('entity_type'),
    entityId: uuid('entity_id'),
    before: jsonb('before'),
    after: jsonb('after'),
    requestId: text('request_id').notNull(),
    ip: text('ip').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('audit_log_actor_id_idx').on(table.actorId),
    index('audit_log_entity_idx').on(table.entityType, table.entityId),
  ],
);

// §5.1: append-only order event log — every status change and every
// cancellation/no-show/handover event, written in the same transaction as
// the state change it records. No update/delete paths in code.
export const orderEvents = pgTable(
  'order_events',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    orderId: uuid('order_id')
      .notNull()
      .references(() => orders.id),
    kind: orderEventKind('kind').notNull(),
    fromStatus: orderStatus('from_status'),
    toStatus: orderStatus('to_status'),
    // Actor mirrors audit_log: the auth subject/email snapshot (founders have
    // no users row); null for system events (expiry job, provider webhooks).
    actorUserId: text('actor_user_id'),
    actorEmail: text('actor_email'),
    actorRole: text('actor_role'),
    pickupPointId: uuid('pickup_point_id').references(() => pickupPoints.id),
    reason: text('reason'),
    statement: text('statement'),
    photoKey: text('photo_key'),
    // D-LC: recorded penalty where a late-cancellation penalty applies.
    penaltyCents: bigint('penalty_cents', { mode: 'bigint' }),
    occurredAt: timestamp('occurred_at', { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('order_events_order_id_idx').on(table.orderId),
    index('order_events_kind_idx').on(table.kind),
    check(
      'order_events_penalty_bounds',
      sql`${table.penaltyCents} IS NULL OR (${table.penaltyCents} >= 0 AND ${table.penaltyCents} <= 5000)`,
    ),
    check(
      'order_events_status_change_check',
      sql`(${table.kind} = 'status_changed' AND ${table.fromStatus} IS NOT NULL AND ${table.toStatus} IS NOT NULL) OR (${table.kind} <> 'status_changed')`,
    ),
  ],
);

// §5.1: a case is a separate record, never an order status (ROADMAP §2.6).
// Opened by buyers, sellers or the platform; resolved only through a founder
// review (the D-CW queue arrives in TC.7).
export const cases = pgTable(
  'cases',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    orderId: uuid('order_id')
      .notNull()
      .references(() => orders.id),
    type: caseType('type').notNull(),
    status: caseStatus('status').notNull().default('open'),
    openedByUserId: uuid('opened_by_user_id').references(() => users.id),
    statement: text('statement'),
    photoKey: text('photo_key'),
    resolution: text('resolution'),
    resolvedByUserId: uuid('resolved_by_user_id').references(() => users.id),
    resolvedAt: timestamp('resolved_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('cases_order_id_idx').on(table.orderId),
    index('cases_status_idx').on(table.status),
    check(
      'cases_resolution_check',
      sql`(${table.status} = 'open' AND ${table.resolution} IS NULL AND ${table.resolvedByUserId} IS NULL AND ${table.resolvedAt} IS NULL) OR (${table.status} = 'resolved' AND ${table.resolution} IS NOT NULL AND ${table.resolvedByUserId} IS NOT NULL AND ${table.resolvedAt} IS NOT NULL)`,
    ),
  ],
);
