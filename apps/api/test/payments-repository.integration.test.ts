import { config as loadDotenv } from 'dotenv';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';

import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import * as schema from '../src/db/schema.js';
import { PaymentsRepository } from '../src/repositories/payments-repository.js';

loadDotenv({ path: resolve(import.meta.dirname, '../../../.env') });

const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;

const describeWithDb = TEST_DATABASE_URL ? describe : describe.skip;

const NOW = new Date('2026-12-06T00:00:00.000Z');

function inserted<T>(rows: Array<T | undefined>): T {
  const row = rows[0];
  if (row === undefined) {
    throw new Error('expected one inserted row');
  }
  return row;
}

describeWithDb('PaymentsRepository (real Postgres)', () => {
  let pool: Pool;
  let db: ReturnType<typeof drizzle<typeof schema>>;
  let repo: PaymentsRepository;

  beforeAll(async () => {
    pool = new Pool({ connectionString: TEST_DATABASE_URL, max: 5 });
    db = drizzle(pool, { schema });
    await migrate(db, { migrationsFolder: resolve(import.meta.dirname, '../drizzle') });
    repo = new PaymentsRepository(db);
  });

  beforeEach(async () => {
    await pool.query(
      'TRUNCATE TABLE payments, orders, order_events, cases, listings, species, vessels, seller_pickup_points, pickup_points, seller_accounts, users CASCADE',
    );
  });

  afterAll(async () => {
    await pool.end();
  });

  async function seedOrder(): Promise<string> {
    const seller = inserted(
      await db
        .insert(schema.sellerAccounts)
        .values({
          abn: `it-abn-${randomUUID()}`,
          legalName: 'IT Fisher',
          displayName: 'IT Fisher',
          primaryMethod: 'line',
          status: 'approved',
        })
        .returning(),
    );
    const species = inserted(
      await db
        .insert(schema.species)
        .values({ name: `Snapper ${randomUUID()}`, active: true })
        .returning(),
    );
    const vessel = inserted(
      await db
        .insert(schema.vessels)
        .values({
          sellerAccountId: seller.id,
          name: 'Samurai II',
          boatMark: `BM-${randomUUID()}`,
          licence: 'LIC-123',
          permittedSymbols: ['L1'],
        })
        .returning(),
    );
    const point = inserted(
      await db
        .insert(schema.pickupPoints)
        .values({
          name: `Manly ${randomUUID()}`,
          address: '1 Wyvernleigh Cl, Manly QLD 4179',
          status: 'approved',
          proposedBySellerAccountId: seller.id,
        })
        .returning(),
    );
    const listing = inserted(
      await db
        .insert(schema.listings)
        .values({
          sellerAccountId: seller.id,
          vesselId: vessel.id,
          speciesId: species.id,
          pickupPointId: point.id,
          status: 'published',
          totalGrams: 2000,
          availableGrams: 2000,
          minGrams: 500,
          pricePerKgCents: 2500n,
          caughtAt: NOW,
          method: 'line',
          area: 'Moreton Bay',
          photoKey: 'listings/it/photo.jpg',
          pickupWindowStart: new Date('2026-12-06T02:00:00.000Z'),
          pickupWindowEnd: new Date('2026-12-06T04:00:00.000Z'),
          displaySellerName: 'IT Fisher',
          displayVesselName: 'Samurai II',
          displayBoatMark: vessel.boatMark,
          displaySpeciesName: species.name,
          displayPickupPointName: point.name,
          displayPickupPointAddress: point.address,
        })
        .returning(),
    );
    const user = inserted(
      await db
        .insert(schema.users)
        .values({
          authSubject: `user_${randomUUID()}`,
          email: 'buyer@example.com',
          displayName: 'Buyer',
        })
        .returning(),
    );
    const order = inserted(
      await db
        .insert(schema.orders)
        .values({
          buyerUserId: user.id,
          listingId: listing.id,
          sellerAccountId: seller.id,
          grams: 500,
          itemTotalCents: 1250n,
          commissionCents: 125n,
          totalCents: 1250n,
          reservationExpiresAt: new Date('2026-12-06T00:10:00.000Z'),
          cancelCutoffHours: 24,
          cancelPenaltyCents: 1000n,
          idempotencyKey: `order-${randomUUID()}`,
        })
        .returning(),
    );
    return order.id;
  }

  function draft(orderId: string, intentId = `fake_${randomUUID().replaceAll('-', '')}`) {
    return {
      orderId,
      provider: 'fake' as const,
      providerIntentId: intentId,
      amountCents: 1250n,
      currency: 'aud',
      method: 'card' as const,
      now: NOW,
    };
  }

  it('creates a pending payment and finds it by intent id', async () => {
    const orderId = await seedOrder();
    const created = await repo.create(draft(orderId));
    expect(created.status).toBe('created');
    if (created.status !== 'created') return;
    expect(created.row.status).toBe('pending');
    expect(created.row.providerIntentId).toBe(`fake_${created.row.providerIntentId.slice(5)}`);

    const found = await repo.findByProviderIntent(created.row.providerIntentId);
    expect(found?.orderId).toBe(orderId);
    expect(found?.status).toBe('pending');
  });

  it('replays the same intent id without creating a second row', async () => {
    const orderId = await seedOrder();
    const intentId = `fake_${randomUUID().replaceAll('-', '')}`;
    const first = await repo.create(draft(orderId, intentId));
    const second = await repo.create(draft(orderId, intentId));
    expect(first.status).toBe('created');
    expect(second.status).toBe('intent_exists');
    if (second.status !== 'intent_exists') return;
    expect(second.row.providerIntentId).toBe(intentId);
    expect(await repo.findForOrder(orderId)).toHaveLength(1);
  });

  it('rejects a second concurrent pending intent for the same order', async () => {
    const orderId = await seedOrder();
    const first = await repo.create(draft(orderId));
    expect(first.status).toBe('created');
    const second = await repo.create(draft(orderId));
    expect(second.status).toBe('intent_exists');
    if (second.status !== 'intent_exists') return;
    if (first.status !== 'created') return;
    expect(second.row.providerIntentId).toBe(first.row.providerIntentId);
    expect(await repo.findForOrder(orderId)).toHaveLength(1);
  });

  it('allows a fresh intent after a failed payment', async () => {
    const orderId = await seedOrder();
    const first = await repo.create(draft(orderId));
    if (first.status !== 'created') throw new Error('expected created');
    await repo.markFailed(first.row.providerIntentId, 'simulated_failure', NOW);
    const second = await repo.create(draft(orderId));
    expect(second.status).toBe('created');
    expect(await repo.findForOrder(orderId)).toHaveLength(2);
  });

  it('marks succeeded only from pending and is not replayable', async () => {
    const orderId = await seedOrder();
    const created = await repo.create(draft(orderId));
    if (created.status !== 'created') throw new Error('expected created');

    const marked = await repo.markSucceeded(created.row.providerIntentId, NOW);
    expect(marked.status).toBe('updated');
    const replay = await repo.markSucceeded(created.row.providerIntentId, NOW);
    expect(replay.status).toBe('conflict');
  });

  it('blocks a second succeeded payment for the same order at the database level', async () => {
    const orderId = await seedOrder();
    const first = await repo.create(draft(orderId));
    if (first.status !== 'created') throw new Error('expected created');
    await repo.markSucceeded(first.row.providerIntentId, NOW);

    const second = await repo.create(draft(orderId));
    if (second.status !== 'created') throw new Error('expected second intent');
    const marked = await repo.markSucceeded(second.row.providerIntentId, NOW);
    expect(marked.status).toBe('conflict');

    const rows = await repo.findForOrder(orderId);
    expect(rows.filter((row) => row.status === 'succeeded')).toHaveLength(1);
  });

  it('marks failed, cancelled and requires_review conditionally with failure codes', async () => {
    const failedOrderId = await seedOrder();
    const failed = await repo.create(draft(failedOrderId));
    if (failed.status !== 'created') throw new Error('expected created');
    const failedMarked = await repo.markFailed(
      failed.row.providerIntentId,
      'simulated_failure',
      NOW,
    );
    expect(failedMarked.status).toBe('updated');
    if (failedMarked.status !== 'updated') return;
    expect(failedMarked.row.status).toBe('failed');
    expect(failedMarked.row.failureCode).toBe('simulated_failure');

    const cancelledOrderId = await seedOrder();
    const cancelled = await repo.create(draft(cancelledOrderId));
    if (cancelled.status !== 'created') throw new Error('expected created');
    const cancelledMarked = await repo.markCancelled(cancelled.row.providerIntentId, NOW);
    expect(cancelledMarked.status).toBe('updated');
    if (cancelledMarked.status !== 'updated') return;
    expect(cancelledMarked.row.failureCode).toBeNull();

    const reviewOrderId = await seedOrder();
    const review = await repo.create(draft(reviewOrderId));
    if (review.status !== 'created') throw new Error('expected created');
    const reviewMarked = await repo.markRequiresReview(
      review.row.providerIntentId,
      'AMOUNT_MISMATCH',
      NOW,
    );
    expect(reviewMarked.status).toBe('updated');
    if (reviewMarked.status !== 'updated') return;
    expect(reviewMarked.row.status).toBe('requires_review');
    expect(reviewMarked.row.failureCode).toBe('AMOUNT_MISMATCH');
  });

  it('rejects a failure code longer than 60 characters', async () => {
    const orderId = await seedOrder();
    const created = await repo.create(draft(orderId));
    if (created.status !== 'created') throw new Error('expected created');
    await expect(
      repo.markFailed(created.row.providerIntentId, 'x'.repeat(61), NOW),
    ).rejects.toThrow();
  });
});
