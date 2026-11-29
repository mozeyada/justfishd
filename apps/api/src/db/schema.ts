import type {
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

export const userStatus = pgEnum('user_status', ['active', 'paused']);
export const sellerStatus = pgEnum('seller_status', SELLER_STATUSES);
export const sellerPrimaryMethod = pgEnum('seller_primary_method', SELLER_PRIMARY_METHODS);
export const sellerDocumentKind = pgEnum('seller_document_kind', SELLER_DOCUMENT_KINDS);
export const pickupPointStatus = pgEnum('pickup_point_status', PICKUP_POINT_STATUSES);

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
    check(
      'pickup_points_name_bounds',
      sql`char_length(${table.name}) BETWEEN 1 AND 120`,
    ),
    check(
      'pickup_points_address_bounds',
      sql`char_length(${table.address}) BETWEEN 1 AND 240`,
    ),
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
