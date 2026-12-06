import { config as loadDotenv } from 'dotenv';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';

import { and, eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import * as schema from '../src/db/schema.js';
import { CaseRepository } from '../src/repositories/case-repository.js';
import { ListingRepository } from '../src/repositories/listing-repository.js';
import { OrderRepository } from '../src/repositories/order-repository.js';
import type { OrderCreateInput } from '../src/repositories/order-repository.js';

loadDotenv({ path: resolve(import.meta.dirname, '../../../.env') });

const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;

const describeWithDb = TEST_DATABASE_URL ? describe : describe.skip;

const RESERVATION_MINUTES = 10;

function inserted<T>(rows: Array<T | undefined>): T {
  const row = rows[0];
  if (row === undefined) {
    throw new Error('expected one inserted row');
  }
  return row;
}

describeWithDb('OrderRepository (real Postgres)', () => {
  let pool: Pool;
  let db: ReturnType<typeof drizzle<typeof schema>>;
  let repo: OrderRepository;
  let caseRepo: CaseRepository;
  let listingRepo: ListingRepository;

  beforeAll(async () => {
    pool = new Pool({ connectionString: TEST_DATABASE_URL, max: 5 });
    db = drizzle(pool, { schema });
    // The 0007 migration seeds the pilot platform_settings row exactly once;
    // this file must not truncate that table.
    await migrate(db, { migrationsFolder: resolve(import.meta.dirname, '../drizzle') });
    repo = new OrderRepository(db);
    caseRepo = new CaseRepository(db);
    listingRepo = new ListingRepository(db);
  });

  beforeEach(async () => {
    await pool.query(
      'TRUNCATE TABLE orders, order_events, cases, listings, species, vessels, seller_pickup_points, pickup_points, seller_accounts, users CASCADE',
    );
  });

  afterAll(async () => {
    await pool.end();
  });

  async function seedSeller(overrides: Partial<typeof schema.sellerAccounts.$inferInsert> = {}) {
    return inserted(
      await db
        .insert(schema.sellerAccounts)
        .values({
          abn: `it-abn-${randomUUID()}`,
          legalName: `IT Fisher ${randomUUID()}`,
          displayName: 'IT Fisher',
          primaryMethod: 'line',
          status: 'approved',
          ...overrides,
        })
        .returning(),
    );
  }

  async function seedSpecies(overrides: Partial<typeof schema.species.$inferInsert> = {}) {
    return inserted(
      await db
        .insert(schema.species)
        .values({ name: `Snapper ${randomUUID()}`, active: true, ...overrides })
        .returning(),
    );
  }

  async function seedVessel(sellerAccountId: string) {
    return inserted(
      await db
        .insert(schema.vessels)
        .values({
          sellerAccountId,
          name: 'Samurai II',
          boatMark: `BM-${randomUUID()}`,
          licence: 'LIC-123',
          permittedSymbols: ['L1'],
        })
        .returning(),
    );
  }

  async function seedPoint(sellerAccountId: string) {
    return inserted(
      await db
        .insert(schema.pickupPoints)
        .values({
          name: `Manly ${randomUUID()}`,
          address: '1 Wyvernleigh Cl, Manly QLD 4179',
          status: 'approved',
          proposedBySellerAccountId: sellerAccountId,
        })
        .returning(),
    );
  }

  async function seedListing(
    options: {
      status?: 'draft' | 'published';
      availableGrams?: number;
      totalGrams?: number;
      windowStart?: Date;
      windowEnd?: Date;
    } = {},
  ): Promise<typeof schema.listings.$inferSelect> {
    const seller = await seedSeller();
    const species = await seedSpecies();
    const vessel = await seedVessel(seller.id);
    const point = await seedPoint(seller.id);
    const base = options.windowStart ?? new Date(Date.now() + 24 * 60 * 60 * 1000);
    const row = await listingRepo.create({
      sellerAccountId: seller.id,
      vesselId: vessel.id,
      speciesId: species.id,
      pickupPointId: point.id,
      content: {
        totalGrams: options.totalGrams ?? 20_000,
        minGrams: 500,
        pricePerKgCents: 4500n,
        caughtAt: new Date('2026-11-28T02:00:00.000Z'),
        method: 'line',
        port: null,
        area: 'Moreton Bay',
        sizeNote: null,
        photoKey: `listings/${randomUUID()}.jpg`,
        pickupWindowStart: base,
        pickupWindowEnd: options.windowEnd ?? new Date(base.getTime() + 2 * 60 * 60 * 1000),
      },
      display: {
        displaySellerName: 'IT Fisher',
        displayBoatName: 'Samurai II',
        displayVesselName: 'Samurai II',
        displayBoatMark: 'BM-123',
        displaySpeciesName: 'Snapper',
        displayPickupPointName: 'Manly',
        displayPickupPointAddress: '1 Wyvernleigh Cl, Manly QLD 4179',
      },
    });
    const updated = await db
      .update(schema.listings)
      .set({
        status: options.status ?? 'published',
        availableGrams: options.availableGrams ?? row.totalGrams,
      })
      .where(eq(schema.listings.id, row.id))
      .returning();
    return inserted(updated);
  }

  function orderInput(
    listing: typeof schema.listings.$inferSelect,
    overrides: Partial<OrderCreateInput> = {},
  ): OrderCreateInput {
    const now = new Date();
    return {
      orderId: randomUUID(),
      actor: { authSubject: `buyer-${randomUUID()}`, email: 'buyer@example.com' },
      idempotencyKey: randomUUID(),
      listingId: listing.id,
      sellerAccountId: listing.sellerAccountId,
      grams: 500,
      itemTotalCents: 2250n,
      commissionCents: 225n,
      totalCents: 2250n,
      deliveryFeeCents: 0n,
      cancelCutoffHours: 24,
      cancelPenaltyCents: 1000n,
      reservationExpiresAt: new Date(now.getTime() + RESERVATION_MINUTES * 60 * 1000),
      now,
      ...overrides,
    };
  }

  async function seedPayment(
    orderId: string,
    overrides: Partial<typeof schema.payments.$inferInsert> = {},
  ) {
    return inserted(
      await db
        .insert(schema.payments)
        .values({
          orderId,
          provider: 'fake',
          providerIntentId: `fake_${randomUUID()}`,
          amountCents: 2250n,
          currency: 'aud',
          status: 'pending',
          ...overrides,
        })
        .returning(),
    );
  }

  it('reserves stock and creates the order with snapshots in one transaction', async () => {
    const listing = await seedListing({ availableGrams: 20_000 });
    const input = orderInput(listing, { grams: 2000 });

    const result = await repo.create(input);
    expect(result.status).toBe('created');
    if (result.status !== 'created') {
      throw new Error('expected created');
    }
    const order = result.row;
    expect(order.status).toBe('payment_pending');
    expect(order.grams).toBe(2000);
    expect(order.itemTotalCents).toBe(2250n);
    expect(order.commissionCents).toBe(225n);
    expect(order.totalCents).toBe(2250n);
    expect(order.deliveryFeeCents).toBe(0n);
    expect(order.deliveryMethod).toBe('pickup');
    expect(order.cancelCutoffHours).toBe(24);
    expect(order.cancelPenaltyCents).toBe(1000n);
    expect(order.idempotencyKey).toBe(input.idempotencyKey);
    expect(order.reservationExpiresAt.getTime()).toBe(
      input.now.getTime() + RESERVATION_MINUTES * 60 * 1000,
    );

    const stored = await db
      .select()
      .from(schema.listings)
      .where(eq(schema.listings.id, listing.id))
      .limit(1);
    expect(stored[0]?.availableGrams).toBe(18_000);

    const buyers = await db
      .select()
      .from(schema.users)
      .where(eq(schema.users.authSubject, input.actor.authSubject));
    expect(buyers).toHaveLength(1);
    expect(buyers[0]?.displayName).toBe('buyer@example.com');
  });

  it('replays the same idempotency key without reserving stock twice', async () => {
    const listing = await seedListing({ availableGrams: 20_000 });
    const input = orderInput(listing);

    const first = await repo.create(input);
    expect(first.status).toBe('created');
    if (first.status !== 'created') {
      throw new Error('expected created');
    }

    const second = await repo.create(input);
    expect(second.status).toBe('order_exists');
    if (second.status !== 'order_exists') {
      throw new Error('expected order_exists');
    }
    expect(second.row.id).toBe(first.row.id);

    const stored = await db
      .select()
      .from(schema.listings)
      .where(eq(schema.listings.id, listing.id))
      .limit(1);
    expect(stored[0]?.availableGrams).toBe(19_500);
  });

  it('refuses when stock is insufficient', async () => {
    const listing = await seedListing({ availableGrams: 1000 });

    const result = await repo.create(orderInput(listing, { grams: 1500 }));
    expect(result.status).toBe('unavailable');

    const orders = await db.select().from(schema.orders);
    expect(orders).toHaveLength(0);
    const stored = await db
      .select()
      .from(schema.listings)
      .where(eq(schema.listings.id, listing.id))
      .limit(1);
    expect(stored[0]?.availableGrams).toBe(1000);
  });

  it('refuses a non-published listing', async () => {
    const listing = await seedListing({ status: 'draft' });

    const result = await repo.create(orderInput(listing));
    expect(result.status).toBe('unavailable');
  });

  it('refuses when the pickup window has ended', async () => {
    const ended = new Date(Date.now() - 60 * 60 * 1000);
    const listing = await seedListing({
      windowStart: new Date(ended.getTime() - 2 * 60 * 60 * 1000),
      windowEnd: ended,
    });

    const result = await repo.create(orderInput(listing));
    expect(result.status).toBe('unavailable');
  });

  it('returns the orderable listing with the seller cancel policy', async () => {
    const listing = await seedListing({ availableGrams: 20_000 });
    const seller = await db
      .select()
      .from(schema.sellerAccounts)
      .where(eq(schema.sellerAccounts.id, listing.sellerAccountId))
      .limit(1);

    const orderable = await repo.getOrderableListing(listing.id);
    expect(orderable).toMatchObject({
      listingId: listing.id,
      sellerAccountId: listing.sellerAccountId,
      sellerStatus: 'approved',
      status: 'published',
      availableGrams: 20_000,
      minGrams: 500,
      pricePerKgCents: 4500n,
      cancelCutoffHours: 24,
      cancelPenaltyCents: 1000n,
    });
    expect(seller[0]?.cancelCutoffHours).toBe(24);
    expect(seller[0]?.cancelPenaltyCents).toBe(1000n);

    await expect(repo.getOrderableListing(randomUUID())).resolves.toBeUndefined();
  });

  it('returns the active platform settings seeded by the migration', async () => {
    const settings = await repo.getActivePlatformSettings();
    expect(settings).toEqual({
      commissionBps: 1000,
      buyerFeeCents: 0n,
      reservationMinutes: 10,
      killSwitch: false,
    });
  });

  it('expires unpaid reservations, returns stock once and leaves paid orders alone', async () => {
    const listing = await seedListing({ availableGrams: 20_000 });
    const now = new Date();

    const expired = await repo.create(
      orderInput(listing, {
        grams: 500,
        reservationExpiresAt: new Date(now.getTime() - 1000),
      }),
    );
    expect(expired.status).toBe('created');
    const pending = await repo.create(
      orderInput(listing, {
        grams: 500,
        reservationExpiresAt: new Date(now.getTime() + 2 * 60 * 1000),
      }),
    );
    expect(pending.status).toBe('created');
    if (pending.status !== 'created' || expired.status !== 'created') {
      throw new Error('expected created orders');
    }

    const count = await repo.expireExpiredReservations(now);
    expect(count).toBe(1);

    let stored = await db
      .select()
      .from(schema.listings)
      .where(eq(schema.listings.id, listing.id))
      .limit(1);
    expect(stored[0]?.availableGrams).toBe(19_500);

    const orders = await db.select().from(schema.orders).orderBy(schema.orders.createdAt);
    expect(orders.map((order) => order.status)).toEqual(['expired', 'payment_pending']);

    // The sweep appends one system event per expired order (no actor).
    const events = await db.select().from(schema.orderEvents);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      orderId: expired.row.id,
      kind: 'status_changed',
      fromStatus: 'payment_pending',
      toStatus: 'expired',
      actorUserId: null,
      actorEmail: null,
      actorRole: null,
    });

    // Retry is a no-op: the status pin leaves the already-expired order out.
    const retry = await repo.expireExpiredReservations(new Date(now.getTime() + 60_000));
    expect(retry).toBe(0);
    stored = await db
      .select()
      .from(schema.listings)
      .where(eq(schema.listings.id, listing.id))
      .limit(1);
    expect(stored[0]?.availableGrams).toBe(19_500);
    expect(await db.select().from(schema.orderEvents)).toHaveLength(1);

    // A paid order is never expired by the job.
    await db
      .update(schema.orders)
      .set({ status: 'paid', reservationExpiresAt: new Date(now.getTime() - 2000) })
      .where(eq(schema.orders.id, pending.row.id));
    const afterPay = await repo.expireExpiredReservations(new Date());
    expect(afterPay).toBe(0);
  });

  it('guards stock release against exceeding the listing total', async () => {
    const listing = await seedListing({ availableGrams: 20_000 });
    const now = new Date();

    const created = await repo.create(
      orderInput(listing, {
        grams: 500,
        reservationExpiresAt: new Date(now.getTime() - 1000),
      }),
    );
    expect(created.status).toBe('created');

    // Simulate drifted state: available + reserved exceeds total.
    await db
      .update(schema.listings)
      .set({ availableGrams: 19_900 })
      .where(eq(schema.listings.id, listing.id));

    const count = await repo.expireExpiredReservations(now);
    expect(count).toBe(1);

    const stored = await db
      .select()
      .from(schema.listings)
      .where(eq(schema.listings.id, listing.id))
      .limit(1);
    expect(stored[0]?.availableGrams).toBe(20_000);
    expect(stored[0]?.totalGrams).toBe(20_000);
  });

  it('expires one order, cancels its pending payment and returns stock once', async () => {
    const listing = await seedListing({ availableGrams: 20_000 });
    const now = new Date();
    const created = await repo.create(
      orderInput(listing, { reservationExpiresAt: new Date(now.getTime() - 1000) }),
    );
    expect(created.status).toBe('created');
    if (created.status !== 'created') {
      throw new Error('expected created');
    }
    const pending = await seedPayment(created.row.id);
    const succeeded = await seedPayment(created.row.id, { status: 'succeeded' });

    const result = await repo.expireReservation(created.row.id, now);
    expect(result.status).toBe('expired');

    const stored = await db
      .select()
      .from(schema.listings)
      .where(eq(schema.listings.id, listing.id))
      .limit(1);
    expect(stored[0]?.availableGrams).toBe(20_000);

    const order = await db
      .select()
      .from(schema.orders)
      .where(eq(schema.orders.id, created.row.id))
      .limit(1);
    expect(order[0]?.status).toBe('expired');

    const events = await db
      .select()
      .from(schema.orderEvents)
      .where(eq(schema.orderEvents.orderId, created.row.id));
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ fromStatus: 'payment_pending', toStatus: 'expired' });

    const after = await db
      .select()
      .from(schema.payments)
      .where(eq(schema.payments.orderId, created.row.id));
    const byId = new Map(after.map((payment) => [payment.id, payment.status]));
    expect(byId.get(pending.id)).toBe('cancelled');
    expect(byId.get(succeeded.id)).toBe('succeeded');

    // Retry is a no-op: no second event, no second stock return.
    const retry = await repo.expireReservation(created.row.id, new Date(now.getTime() + 1000));
    expect(retry.status).toBe('no_op');
    const afterRetry = await db
      .select()
      .from(schema.orderEvents)
      .where(eq(schema.orderEvents.orderId, created.row.id));
    expect(afterRetry).toHaveLength(1);
  });

  it('no-ops expireReservation for unknown, paid and not-yet-due orders', async () => {
    const listing = await seedListing({ availableGrams: 20_000 });
    const now = new Date();
    const due = await repo.create(
      orderInput(listing, { reservationExpiresAt: new Date(now.getTime() + 60_000) }),
    );
    expect(due.status).toBe('created');
    if (due.status !== 'created') {
      throw new Error('expected created');
    }

    await expect(repo.expireReservation(randomUUID(), now)).resolves.toEqual({ status: 'no_op' });
    await expect(repo.expireReservation(due.row.id, now)).resolves.toEqual({ status: 'no_op' });

    const paid = await repo.transitionOrderStatus({
      orderId: due.row.id,
      from: 'payment_pending',
      to: 'paid',
      kind: 'status_changed',
      now,
    });
    expect(paid.status).toBe('transitioned');
    await expect(repo.expireReservation(due.row.id, now)).resolves.toEqual({ status: 'no_op' });

    // Only the manual paid transition wrote an event.
    const events = await db.select().from(schema.orderEvents);
    expect(events).toHaveLength(1);
  });

  it('the sweep cancels every pending payment for expired orders and leaves succeeded ones alone', async () => {
    const listing = await seedListing({ availableGrams: 20_000 });
    const now = new Date();
    const first = await repo.create(
      orderInput(listing, { reservationExpiresAt: new Date(now.getTime() - 1000) }),
    );
    const second = await repo.create(
      orderInput(listing, { reservationExpiresAt: new Date(now.getTime() - 2000) }),
    );
    expect(first.status).toBe('created');
    expect(second.status).toBe('created');
    if (first.status !== 'created' || second.status !== 'created') {
      throw new Error('expected created orders');
    }
    const firstPending = await seedPayment(first.row.id);
    const firstSucceeded = await seedPayment(first.row.id, { status: 'succeeded' });
    const secondPending = await seedPayment(second.row.id);

    const count = await repo.expireExpiredReservations(now);
    expect(count).toBe(2);

    const after = await db.select().from(schema.payments);
    const byId = new Map(after.map((payment) => [payment.id, payment.status]));
    expect(byId.get(firstPending.id)).toBe('cancelled');
    expect(byId.get(firstSucceeded.id)).toBe('succeeded');
    expect(byId.get(secondPending.id)).toBe('cancelled');
  });

  it('scopes buyer reads to the owner and paginates newest-first', async () => {
    const listingA = await seedListing();
    const listingB = await seedListing();

    async function createOrder(
      listing: typeof schema.listings.$inferSelect,
      authSubject: string,
      createdAt: Date,
    ): Promise<{ id: string; createdAt: Date }> {
      const result = await repo.create(
        orderInput(listing, {
          actor: { authSubject, email: `${authSubject}@example.com` },
          now: createdAt,
          reservationExpiresAt: new Date(createdAt.getTime() + RESERVATION_MINUTES * 60 * 1000),
        }),
      );
      expect(result.status).toBe('created');
      if (result.status !== 'created') {
        throw new Error('expected created');
      }
      await db.update(schema.orders).set({ createdAt }).where(eq(schema.orders.id, result.row.id));
      return { id: result.row.id, createdAt };
    }

    const buyer1 = 'buyer-one';
    const buyer2 = 'buyer-two';
    const oldest = await createOrder(listingA, buyer1, new Date('2026-11-10T00:00:00.000Z'));
    const middle = await createOrder(listingB, buyer1, new Date('2026-11-15T00:00:00.000Z'));
    const newest = await createOrder(listingA, buyer1, new Date('2026-11-20T00:00:00.000Z'));
    await createOrder(listingB, buyer2, new Date('2026-11-21T00:00:00.000Z'));

    const page1 = await repo.listForBuyer(buyer1, { after: undefined, limit: 2 });
    expect(page1.hasMore).toBe(true);
    expect(page1.orders.map((row) => row.order.id)).toEqual([newest.id, middle.id]);

    const last = page1.orders[page1.orders.length - 1];
    if (last === undefined) {
      throw new Error('expected a last row');
    }
    const page2 = await repo.listForBuyer(buyer1, {
      after: { createdAt: last.order.createdAt, id: last.order.id },
      limit: 2,
    });
    expect(page2.hasMore).toBe(false);
    expect(page2.orders.map((row) => row.order.id)).toEqual([oldest.id]);

    const other = await repo.listForBuyer(buyer2, { after: undefined, limit: 50 });
    expect(other.orders).toHaveLength(1);
    expect(other.orders[0]?.order.buyerUserId).not.toBe(page1.orders[0]?.order.buyerUserId);

    await expect(repo.getOrderForBuyer(newest.id, buyer2)).resolves.toBeUndefined();
    const detail = await repo.getOrderForBuyer(newest.id, buyer1);
    expect(detail).toMatchObject({
      displaySpeciesName: 'Snapper',
      displaySellerName: 'IT Fisher',
      displayPickupPointName: 'Manly',
      displayPickupPointAddress: '1 Wyvernleigh Cl, Manly QLD 4179',
    });
  });

  it('lets exactly one of two concurrent reservations win the last stock', async () => {
    const listing = await seedListing({ availableGrams: 500 });

    const results = await Promise.all([
      repo.create(orderInput(listing, { grams: 500 })),
      repo.create(orderInput(listing, { grams: 500 })),
    ]);
    const statuses = results.map((result) => result.status).sort();
    expect(statuses).toEqual(['created', 'unavailable']);

    const stored = await db
      .select()
      .from(schema.listings)
      .where(eq(schema.listings.id, listing.id))
      .limit(1);
    expect(stored[0]?.availableGrams).toBe(0);

    const orders = await db
      .select()
      .from(schema.orders)
      .where(eq(schema.orders.listingId, listing.id));
    expect(orders).toHaveLength(1);
  });

  it('lets exactly one of two concurrent same-key creates win', async () => {
    const listing = await seedListing({ availableGrams: 20_000 });
    const input = orderInput(listing);

    const results = await Promise.all([repo.create(input), repo.create(input)]);
    const statuses = results.map((result) => result.status).sort();
    expect(statuses).toEqual(['created', 'order_exists']);
    const created = results.find((result) => result.status === 'created');
    const replayed = results.find((result) => result.status === 'order_exists');
    if (created?.status !== 'created' || replayed?.status !== 'order_exists') {
      throw new Error('expected one created and one order_exists');
    }
    expect(replayed.row.id).toBe(created.row.id);

    const stored = await db
      .select()
      .from(schema.listings)
      .where(eq(schema.listings.id, listing.id))
      .limit(1);
    expect(stored[0]?.availableGrams).toBe(19_500);

    const orders = await db
      .select()
      .from(schema.orders)
      .where(
        and(
          eq(schema.orders.listingId, listing.id),
          eq(schema.orders.idempotencyKey, input.idempotencyKey),
        ),
      );
    expect(orders).toHaveLength(1);
  });

  async function createOrder(listing: typeof schema.listings.$inferSelect) {
    const input = orderInput(listing);
    const result = await repo.create(input);
    if (result.status !== 'created') {
      throw new Error('expected created order');
    }
    return { order: result.row, actor: input.actor };
  }

  it('transitions the status and appends the event in one transaction', async () => {
    const listing = await seedListing({ availableGrams: 20_000 });
    const { order } = await createOrder(listing);
    const occurredAt = new Date('2026-12-06T10:05:00.000Z');

    const result = await repo.transitionOrderStatus({
      orderId: order.id,
      from: 'payment_pending',
      to: 'paid',
      kind: 'status_changed',
      actor: { id: 'fake_buyer_alice', email: 'alice@example.com', role: 'buyer' },
      occurredAt,
      now: new Date('2026-12-06T10:05:01.000Z'),
    });

    expect(result.status).toBe('transitioned');
    if (result.status !== 'transitioned') {
      throw new Error('expected transitioned');
    }
    expect(result.order.status).toBe('paid');
    expect(result.event).toMatchObject({
      orderId: order.id,
      kind: 'status_changed',
      fromStatus: 'payment_pending',
      toStatus: 'paid',
      actorUserId: 'fake_buyer_alice',
      actorEmail: 'alice@example.com',
      actorRole: 'buyer',
      reason: null,
      penaltyCents: null,
    });
    expect(result.event.occurredAt.getTime()).toBe(occurredAt.getTime());
  });

  it('conflicts when the current status is not the pinned from-status', async () => {
    const listing = await seedListing({ availableGrams: 20_000 });
    const { order } = await createOrder(listing);

    const result = await repo.transitionOrderStatus({
      orderId: order.id,
      from: 'paid',
      to: 'ready',
      kind: 'status_changed',
      now: new Date(),
    });

    expect(result.status).toBe('conflict');
    const events = await db
      .select()
      .from(schema.orderEvents)
      .where(eq(schema.orderEvents.orderId, order.id));
    expect(events).toHaveLength(0);
  });

  it('conflicts for an unknown order id without writing an event', async () => {
    const result = await repo.transitionOrderStatus({
      orderId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      from: 'paid',
      to: 'ready',
      kind: 'status_changed',
      now: new Date(),
    });

    expect(result.status).toBe('conflict');
    expect(await db.select().from(schema.orderEvents)).toHaveLength(0);
  });

  it('records a cancellation event with reason and the D-LC penalty', async () => {
    const listing = await seedListing({ availableGrams: 20_000 });
    const { order, actor } = await createOrder(listing);

    const paid = await repo.transitionOrderStatus({
      orderId: order.id,
      from: 'payment_pending',
      to: 'paid',
      kind: 'status_changed',
      now: new Date(),
    });
    expect(paid.status).toBe('transitioned');

    const result = await repo.transitionOrderStatus({
      orderId: order.id,
      from: 'paid',
      to: 'cancelled',
      kind: 'cancelled',
      actor: { id: actor.authSubject, email: actor.email, role: 'buyer' },
      reason: 'Changed my mind',
      penaltyCents: 1000n,
      now: new Date(),
    });

    expect(result.status).toBe('transitioned');
    if (result.status !== 'transitioned') {
      throw new Error('expected transitioned');
    }
    expect(result.order.status).toBe('cancelled');
    expect(result.event).toMatchObject({
      kind: 'cancelled',
      fromStatus: 'paid',
      toStatus: 'cancelled',
      reason: 'Changed my mind',
      penaltyCents: 1000n,
    });
  });

  it('opens a case linked to the order and lists cases per order', async () => {
    const listing = await seedListing({ availableGrams: 20_000 });
    const { order, actor } = await createOrder(listing);

    const row = await caseRepo.create({
      orderId: order.id,
      type: 'buyer_issue',
      openedBy: { id: actor.authSubject },
      statement: 'Fish smells off',
    });

    expect(row).toMatchObject({
      orderId: order.id,
      type: 'buyer_issue',
      status: 'open',
      statement: 'Fish smells off',
      resolution: null,
      resolvedByUserId: null,
      resolvedAt: null,
    });
    const userRows = await db
      .select({ id: schema.users.id })
      .from(schema.users)
      .where(eq(schema.users.authSubject, actor.authSubject));
    expect(row.openedByUserId).toBe(userRows[0]?.id);

    const listed = await caseRepo.listForOrder(order.id);
    expect(listed.map((listedRow) => listedRow.id)).toEqual([row.id]);
  });

  it('rejects a case opener without a users row', async () => {
    const listing = await seedListing({ availableGrams: 20_000 });
    const { order } = await createOrder(listing);

    await expect(
      caseRepo.create({ orderId: order.id, type: 'buyer_issue', openedBy: { id: 'ghost' } }),
    ).rejects.toThrow('expected users row for case opener');
  });

  it('returns the raw order row by id for payment processing', async () => {
    const listing = await seedListing({ availableGrams: 20_000 });
    const { order } = await createOrder(listing);

    const found = await repo.getOrderById(order.id);
    expect(found).toMatchObject({ id: order.id, status: 'payment_pending', grams: 500 });

    await expect(repo.getOrderById(randomUUID())).resolves.toBeUndefined();
  });

  it('re-reserves stock and marks an expired order paid in one transaction (T3a)', async () => {
    const listing = await seedListing({ availableGrams: 20_000 });
    const { order } = await createOrder(listing);

    // Expire through the real sweep so the stock release path also runs.
    const expired = await repo.expireExpiredReservations(
      new Date(Date.now() + RESERVATION_MINUTES * 60 * 1000 + 60_000),
    );
    expect(expired).toBe(1);
    let stored = await db
      .select()
      .from(schema.listings)
      .where(eq(schema.listings.id, listing.id))
      .limit(1);
    expect(stored[0]?.availableGrams).toBe(20_000);

    const occurredAt = new Date('2026-12-06T10:05:00.000Z');
    const result = await repo.reReserveAndMarkPaid({
      orderId: order.id,
      occurredAt,
      now: occurredAt,
    });

    expect(result.status).toBe('paid');
    if (result.status !== 'paid') {
      throw new Error('expected paid');
    }
    expect(result.order.status).toBe('paid');
    expect(result.event).toMatchObject({
      orderId: order.id,
      kind: 'status_changed',
      fromStatus: 'expired',
      toStatus: 'paid',
      actorUserId: null,
    });
    stored = await db
      .select()
      .from(schema.listings)
      .where(eq(schema.listings.id, listing.id))
      .limit(1);
    expect(stored[0]?.availableGrams).toBe(19_500);
  });

  it('marks the order refunded when the late payment cannot re-reserve stock (T3a)', async () => {
    const listing = await seedListing({ availableGrams: 20_000 });
    const { order } = await createOrder(listing);
    await repo.expireExpiredReservations(
      new Date(Date.now() + RESERVATION_MINUTES * 60 * 1000 + 60_000),
    );

    // Drain the listing so the conditional re-reserve loses.
    await db
      .update(schema.listings)
      .set({ availableGrams: 0 })
      .where(eq(schema.listings.id, listing.id));

    const occurredAt = new Date('2026-12-06T10:05:00.000Z');
    const result = await repo.reReserveAndMarkPaid({
      orderId: order.id,
      occurredAt,
      now: occurredAt,
    });

    expect(result.status).toBe('refunded');
    if (result.status !== 'refunded') {
      throw new Error('expected refunded');
    }
    expect(result.order.status).toBe('refunded');
    expect(result.event).toMatchObject({ fromStatus: 'expired', toStatus: 'refunded' });
    const stored = await db
      .select()
      .from(schema.listings)
      .where(eq(schema.listings.id, listing.id))
      .limit(1);
    expect(stored[0]?.availableGrams).toBe(0);
  });

  it('conflicts when the order is not expired and writes no event', async () => {
    const listing = await seedListing({ availableGrams: 20_000 });
    const { order } = await createOrder(listing);

    const result = await repo.reReserveAndMarkPaid({
      orderId: order.id,
      occurredAt: new Date(),
      now: new Date(),
    });
    expect(result.status).toBe('conflict');
    const events = await db
      .select()
      .from(schema.orderEvents)
      .where(eq(schema.orderEvents.orderId, order.id));
    expect(events).toHaveLength(0);
  });
});
