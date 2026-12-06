import type { ListingStatus, OrderEventKind, OrderStatus, SellerStatus } from '@justfishd/domain';
import { and, desc, eq, gte, gt, isNull, lte, sql } from 'drizzle-orm';

import type { Db } from '../db/client.js';
import {
  listings,
  orderEvents,
  orders,
  platformSettings,
  sellerAccounts,
  users,
} from '../db/schema.js';

export type OrderRow = typeof orders.$inferSelect;
export type OrderEventRow = typeof orderEvents.$inferSelect;

export type OrderCreateResult =
  | { status: 'created'; row: OrderRow }
  | { status: 'order_exists'; row: OrderRow }
  | { status: 'unavailable' };

export interface OrderCreateInput {
  actor: { authSubject: string; email: string };
  idempotencyKey: string;
  listingId: string;
  sellerAccountId: string;
  grams: number;
  itemTotalCents: bigint;
  commissionCents: bigint;
  totalCents: bigint;
  deliveryFeeCents: bigint;
  cancelCutoffHours: number;
  cancelPenaltyCents: bigint;
  reservationExpiresAt: Date;
  now: Date;
}

export interface OrderableListing {
  listingId: string;
  sellerAccountId: string;
  sellerStatus: SellerStatus;
  status: ListingStatus;
  availableGrams: number;
  minGrams: number;
  pricePerKgCents: bigint;
  pickupWindowEnd: Date;
  cancelCutoffHours: number;
  cancelPenaltyCents: bigint;
}

export interface ActivePlatformSettings {
  commissionBps: number;
  buyerFeeCents: bigint;
  reservationMinutes: number;
  killSwitch: boolean;
}

export interface OrderDisplayRow {
  order: OrderRow;
  displaySpeciesName: string;
  displaySellerName: string;
  displayPickupPointName: string;
  displayPickupPointAddress: string;
  pickupWindowStart: Date;
  pickupWindowEnd: Date;
}

export interface OrderTransitionActor {
  // Auth subject (Clerk user id or email), mirroring audit_log.actor_id.
  id: string;
  email?: string;
  role?: 'buyer' | 'seller' | 'founder';
}

export interface OrderTransitionInput {
  orderId: string;
  from: OrderStatus;
  to: OrderStatus;
  kind: OrderEventKind;
  actor?: OrderTransitionActor;
  reason?: string;
  penaltyCents?: bigint;
  pickupPointId?: string;
  occurredAt?: Date;
  now: Date;
}

export type OrderTransitionResult =
  { status: 'transitioned'; order: OrderRow; event: OrderEventRow } | { status: 'conflict' };

// T3a: a late verified payment on an expired order re-reserves the stock
// atomically and marks paid, or fully refunds when the listing is gone.
export type ReReserveResult =
  | { status: 'paid'; order: OrderRow; event: OrderEventRow }
  | { status: 'refunded'; order: OrderRow; event: OrderEventRow }
  | { status: 'conflict' };

export interface OrderRepositoryPort {
  getOrderableListing(listingId: string): Promise<OrderableListing | undefined>;
  getActivePlatformSettings(): Promise<ActivePlatformSettings | undefined>;
  findByIdempotency(authSubject: string, idempotencyKey: string): Promise<OrderRow | undefined>;
  create(input: OrderCreateInput): Promise<OrderCreateResult>;
  getOrderForBuyer(orderId: string, authSubject: string): Promise<OrderDisplayRow | undefined>;
  getOrderById(orderId: string): Promise<OrderRow | undefined>;
  listForBuyer(
    authSubject: string,
    options: { after: { createdAt: Date; id: string } | undefined; limit: number },
  ): Promise<{ orders: OrderDisplayRow[]; hasMore: boolean }>;
  expireExpiredReservations(now: Date): Promise<number>;
  transitionOrderStatus(input: OrderTransitionInput): Promise<OrderTransitionResult>;
  reReserveAndMarkPaid(input: {
    orderId: string;
    occurredAt: Date;
    now: Date;
  }): Promise<ReReserveResult>;
}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'cause' in error &&
    typeof (error as { cause?: unknown }).cause === 'object' &&
    (error as { cause: { code?: string } | null }).cause !== null &&
    (error as { cause: { code?: string } }).cause.code === '23505'
  );
}

const buyerDisplayColumns = {
  displaySpeciesName: listings.displaySpeciesName,
  displaySellerName: listings.displaySellerName,
  displayPickupPointName: listings.displayPickupPointName,
  displayPickupPointAddress: listings.displayPickupPointAddress,
  pickupWindowStart: listings.pickupWindowStart,
  pickupWindowEnd: listings.pickupWindowEnd,
};

// Order persistence (§2.7): reservation and order insert happen in one
// transaction. The conditional stock UPDATE pins listing status, remaining
// stock and an open pickup window, so a concurrent sale or listing change
// loses the race instead of overselling. Same-key replays return the
// existing order without touching stock; a true concurrent same-key insert
// hits the unique index, rolls back its reservation and re-reads the winner.
export class OrderRepository implements OrderRepositoryPort {
  constructor(private readonly db: Db) {}

  async getOrderableListing(listingId: string): Promise<OrderableListing | undefined> {
    const rows = await this.db
      .select({
        listingId: listings.id,
        sellerAccountId: listings.sellerAccountId,
        sellerStatus: sellerAccounts.status,
        status: listings.status,
        availableGrams: listings.availableGrams,
        minGrams: listings.minGrams,
        pricePerKgCents: listings.pricePerKgCents,
        pickupWindowEnd: listings.pickupWindowEnd,
        cancelCutoffHours: sellerAccounts.cancelCutoffHours,
        cancelPenaltyCents: sellerAccounts.cancelPenaltyCents,
      })
      .from(listings)
      .innerJoin(sellerAccounts, eq(listings.sellerAccountId, sellerAccounts.id))
      .where(eq(listings.id, listingId))
      .limit(1);
    return rows[0];
  }

  async getActivePlatformSettings(): Promise<ActivePlatformSettings | undefined> {
    const rows = await this.db
      .select({
        commissionBps: platformSettings.commissionBps,
        buyerFeeCents: platformSettings.buyerFeeCents,
        reservationMinutes: platformSettings.reservationMinutes,
        killSwitch: platformSettings.killSwitch,
      })
      .from(platformSettings)
      .where(isNull(platformSettings.effectiveTo))
      .orderBy(desc(platformSettings.effectiveFrom))
      .limit(1);
    return rows[0];
  }

  async findByIdempotency(
    authSubject: string,
    idempotencyKey: string,
  ): Promise<OrderRow | undefined> {
    const rows = await this.db
      .select({ order: orders })
      .from(orders)
      .innerJoin(users, eq(orders.buyerUserId, users.id))
      .where(and(eq(users.authSubject, authSubject), eq(orders.idempotencyKey, idempotencyKey)))
      .limit(1);
    return rows[0]?.order;
  }

  async create(input: OrderCreateInput): Promise<OrderCreateResult> {
    const { actor } = input;
    try {
      return await this.db.transaction(async (tx) => {
        const existing = await tx
          .select({ order: orders })
          .from(orders)
          .innerJoin(users, eq(orders.buyerUserId, users.id))
          .where(
            and(
              eq(users.authSubject, actor.authSubject),
              eq(orders.idempotencyKey, input.idempotencyKey),
            ),
          )
          .limit(1);
        const replay = existing[0]?.order;
        if (replay !== undefined) {
          return { status: 'order_exists', row: replay };
        }

        const reserved = await tx
          .update(listings)
          .set({
            availableGrams: sql`${listings.availableGrams} - ${input.grams}`,
            updatedAt: input.now,
          })
          .where(
            and(
              eq(listings.id, input.listingId),
              eq(listings.status, 'published'),
              gte(listings.availableGrams, input.grams),
              gt(listings.pickupWindowEnd, input.now),
            ),
          )
          .returning({ id: listings.id });
        if (reserved[0] === undefined) {
          return { status: 'unavailable' };
        }

        const buyerUserId = await this.ensureUser(tx, actor.authSubject, actor.email);
        const inserted = await tx
          .insert(orders)
          .values({
            buyerUserId,
            listingId: input.listingId,
            sellerAccountId: input.sellerAccountId,
            grams: input.grams,
            itemTotalCents: input.itemTotalCents,
            commissionCents: input.commissionCents,
            totalCents: input.totalCents,
            deliveryFeeCents: input.deliveryFeeCents,
            reservationExpiresAt: input.reservationExpiresAt,
            cancelCutoffHours: input.cancelCutoffHours,
            cancelPenaltyCents: input.cancelPenaltyCents,
            idempotencyKey: input.idempotencyKey,
          })
          .returning();
        const row = inserted[0];
        if (row === undefined) {
          throw new Error('expected inserted order row');
        }
        return { status: 'created', row };
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        const row = await this.findByIdempotency(actor.authSubject, input.idempotencyKey);
        if (row !== undefined) {
          return { status: 'order_exists', row };
        }
      }
      throw error;
    }
  }

  async getOrderForBuyer(
    orderId: string,
    authSubject: string,
  ): Promise<OrderDisplayRow | undefined> {
    const rows = await this.db
      .select({ order: orders, ...buyerDisplayColumns })
      .from(orders)
      .innerJoin(users, eq(orders.buyerUserId, users.id))
      .innerJoin(listings, eq(orders.listingId, listings.id))
      .where(and(eq(orders.id, orderId), eq(users.authSubject, authSubject)))
      .limit(1);
    return rows[0];
  }

  async getOrderById(orderId: string): Promise<OrderRow | undefined> {
    const rows = await this.db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
    return rows[0];
  }

  async listForBuyer(
    authSubject: string,
    options: { after: { createdAt: Date; id: string } | undefined; limit: number },
  ): Promise<{ orders: OrderDisplayRow[]; hasMore: boolean }> {
    const rows = await this.db
      .select({ order: orders, ...buyerDisplayColumns })
      .from(orders)
      .innerJoin(users, eq(orders.buyerUserId, users.id))
      .innerJoin(listings, eq(orders.listingId, listings.id))
      .where(
        and(
          eq(users.authSubject, authSubject),
          options.after === undefined
            ? undefined
            : sql`(${orders.createdAt}, ${orders.id}) < (${options.after.createdAt.toISOString()}::timestamptz, ${options.after.id}::uuid)`,
        ),
      )
      .orderBy(desc(orders.createdAt), desc(orders.id))
      .limit(options.limit + 1);
    return { orders: rows.slice(0, options.limit), hasMore: rows.length > options.limit };
  }

  // T3: expire every unpaid reservation at or past its deadline and give the
  // stock back. The status pin makes retries no-ops, and the LEAST guard
  // keeps available grams within total (stock is never returned twice).
  async expireExpiredReservations(now: Date): Promise<number> {
    return this.db.transaction(async (tx) => {
      const expired = await tx
        .update(orders)
        .set({ status: 'expired', updatedAt: now })
        .where(and(eq(orders.status, 'payment_pending'), lte(orders.reservationExpiresAt, now)))
        .returning({ id: orders.id, listingId: orders.listingId, grams: orders.grams });
      for (const row of expired) {
        await tx
          .update(listings)
          .set({
            availableGrams: sql`LEAST(${listings.totalGrams}, ${listings.availableGrams} + ${row.grams})`,
            updatedAt: now,
          })
          .where(eq(listings.id, row.listingId));
      }
      if (expired.length > 0) {
        const events = expired.map((row) => ({
          orderId: row.id,
          kind: 'status_changed',
          fromStatus: 'payment_pending',
          toStatus: 'expired',
          occurredAt: now,
        })) satisfies Array<{
          orderId: string;
          kind: OrderEventKind;
          fromStatus: OrderStatus;
          toStatus: OrderStatus;
          occurredAt: Date;
        }>;
        await tx.insert(orderEvents).values(events);
      }
      return expired.length;
    });
  }

  // The single status-transition writer (§6): a conditional UPDATE pins the
  // `from` status so concurrent transitions lose the race, and the matching
  // order_events row is appended in the same transaction. Callers resolve
  // order existence and ownership before calling.
  async transitionOrderStatus(input: OrderTransitionInput): Promise<OrderTransitionResult> {
    return this.db.transaction(async (tx) => {
      const updated = await tx
        .update(orders)
        .set({ status: input.to, updatedAt: input.now })
        .where(and(eq(orders.id, input.orderId), eq(orders.status, input.from)))
        .returning();
      const order = updated[0];
      if (order === undefined) {
        return { status: 'conflict' };
      }
      const inserted = await tx
        .insert(orderEvents)
        .values({
          orderId: order.id,
          kind: input.kind,
          fromStatus: input.from,
          toStatus: input.to,
          actorUserId: input.actor?.id,
          actorEmail: input.actor?.email,
          actorRole: input.actor?.role,
          pickupPointId: input.pickupPointId,
          reason: input.reason,
          penaltyCents: input.penaltyCents,
          occurredAt: input.occurredAt ?? input.now,
        })
        .returning();
      const event = inserted[0];
      if (event === undefined) {
        throw new Error('expected inserted order event row');
      }
      return { status: 'transitioned', order, event };
    });
  }

  // T3a (§2.7): the order expired before the verified payment event landed.
  // One transaction flips the expired order to paid and re-reserves the
  // stock conditionally; when the listing is sold out or closed the order
  // is marked refunded instead (the refund ledger itself ships in TD.5).
  // Both paths append one system order_events row; a stale order status
  // (concurrent sweep or another event) loses with 'conflict' and nothing
  // is written.
  async reReserveAndMarkPaid(input: {
    orderId: string;
    occurredAt: Date;
    now: Date;
  }): Promise<ReReserveResult> {
    return this.db.transaction(async (tx) => {
      const flipped = await tx
        .update(orders)
        .set({ status: 'paid', updatedAt: input.now })
        .where(and(eq(orders.id, input.orderId), eq(orders.status, 'expired')))
        .returning();
      const order = flipped[0];
      if (order === undefined) {
        return { status: 'conflict' };
      }

      const reserved = await tx
        .update(listings)
        .set({
          availableGrams: sql`${listings.availableGrams} - ${order.grams}`,
          updatedAt: input.now,
        })
        .where(
          and(
            eq(listings.id, order.listingId),
            eq(listings.status, 'published'),
            gte(listings.availableGrams, order.grams),
            gt(listings.pickupWindowEnd, input.now),
          ),
        )
        .returning({ id: listings.id });

      if (reserved[0] !== undefined) {
        const inserted = await tx
          .insert(orderEvents)
          .values({
            orderId: order.id,
            kind: 'status_changed',
            fromStatus: 'expired',
            toStatus: 'paid',
            occurredAt: input.occurredAt,
          })
          .returning();
        const event = inserted[0];
        if (event === undefined) {
          throw new Error('expected inserted order event row');
        }
        return { status: 'paid', order, event };
      }

      const refunded = await tx
        .update(orders)
        .set({ status: 'refunded', updatedAt: input.now })
        .where(eq(orders.id, order.id))
        .returning();
      const refundedRow = refunded[0];
      if (refundedRow === undefined) {
        throw new Error('expected refunded order row');
      }
      const inserted = await tx
        .insert(orderEvents)
        .values({
          orderId: order.id,
          kind: 'status_changed',
          fromStatus: 'expired',
          toStatus: 'refunded',
          occurredAt: input.occurredAt,
        })
        .returning();
      const event = inserted[0];
      if (event === undefined) {
        throw new Error('expected inserted order event row');
      }
      return { status: 'refunded', order: refundedRow, event };
    });
  }

  // Idempotent insert; a pre-existing row (concurrent create) wins untouched.
  // Buyers have no display name in the session, so the email stands in.
  private async ensureUser(db: Db, authSubject: string, email: string): Promise<string> {
    const inserted = await db
      .insert(users)
      .values({ authSubject, email, displayName: email })
      .onConflictDoNothing()
      .returning();
    const existing = inserted[0];
    if (existing !== undefined) {
      return existing.id;
    }
    const rows = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.authSubject, authSubject))
      .limit(1);
    const found = rows[0];
    if (found === undefined) {
      throw new Error('expected users row after conflict-free insert');
    }
    return found.id;
  }
}
