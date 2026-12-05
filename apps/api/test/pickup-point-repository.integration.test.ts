import { config as loadDotenv } from 'dotenv';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';

import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { eq } from 'drizzle-orm';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import * as schema from '../src/db/schema.js';
import { PickupPointRepository } from '../src/repositories/pickup-point-repository.js';

loadDotenv({ path: resolve(import.meta.dirname, '../../../.env') });

const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;

const describeWithDb = TEST_DATABASE_URL ? describe : describe.skip;

function inserted<T>(rows: Array<T | undefined>): T {
  const row = rows[0];
  if (row === undefined) {
    throw new Error('expected one inserted row');
  }
  return row;
}

describeWithDb('PickupPointRepository (real Postgres)', () => {
  let pool: Pool;
  let repo: PickupPointRepository;
  let db: ReturnType<typeof drizzle<typeof schema>>;

  beforeAll(async () => {
    pool = new Pool({ connectionString: TEST_DATABASE_URL, max: 5 });
    db = drizzle(pool, { schema });
    await migrate(db, { migrationsFolder: resolve(import.meta.dirname, '../drizzle') });
    repo = new PickupPointRepository(db);
  });

  beforeEach(async () => {
    // Ordering tests need a clean table; the disposable test database is
    // truncated per test here, so integration files must run sequentially
    // (vitest --fileParallelism=false).
    await pool.query('TRUNCATE TABLE seller_pickup_points, pickup_points, seller_accounts CASCADE');
  });

  afterAll(async () => {
    await pool.end();
  });

  async function seedSeller(): Promise<string> {
    const row = inserted(
      await db
        .insert(schema.sellerAccounts)
        .values({
          abn: `it-abn-${randomUUID()}`,
          legalName: `IT Fisher ${randomUUID()}`,
          displayName: 'IT Fisher',
          primaryMethod: 'line',
          status: 'approved',
        })
        .returning({ id: schema.sellerAccounts.id }),
    );
    return row.id;
  }

  async function seedPoint(
    sellerAccountId: string,
    overrides: {
      name?: string;
      status?: (typeof schema.pickupPointStatus.enumValues)[number];
      createdAt?: Date;
    } = {},
  ): Promise<string> {
    const row = inserted(
      await db
        .insert(schema.pickupPoints)
        .values({
          name: overrides.name ?? `Point ${randomUUID()}`,
          address: '1 Wyvernleigh Cl, Manly QLD 4179',
          status: overrides.status ?? 'proposed',
          proposedBySellerAccountId: sellerAccountId,
          ...(overrides.createdAt === undefined ? {} : { createdAt: overrides.createdAt }),
        })
        .returning({ id: schema.pickupPoints.id }),
    );
    return row.id;
  }

  it('lists proposals for the proposing seller only', async () => {
    const alice = await seedSeller();
    const bob = await seedSeller();
    const pointId = await seedPoint(alice, { name: 'Manly Boat Harbour' });

    const alicePoints = await repo.listBySeller(alice);
    expect(alicePoints.map((point) => point.id)).toContain(pointId);
    expect(alicePoints.map((point) => point.name)).toContain('Manly Boat Harbour');

    const bobPoints = await repo.listBySeller(bob);
    expect(bobPoints.map((point) => point.id)).not.toContain(pointId);
  });

  it('includes points linked to the seller in listBySeller without duplicates', async () => {
    const alice = await seedSeller();
    const bob = await seedSeller();
    const pointId = await seedPoint(alice, { name: 'Shared Berth' });

    const approved = await repo.approvePoint({
      id: pointId,
      evidence: 'marina manager email on file',
      confirmedBy: 'fake_user_zee',
    });
    expect(approved?.point.status).toBe('approved');

    const linked = await repo.createLink({
      sellerAccountId: bob,
      pickupPointId: pointId,
      confirmedBy: 'fake_user_zee',
      evidenceNote: 'shared berth agreement',
    });
    expect(linked.status).toBe('created');

    const bobPoints = await repo.listBySeller(bob);
    expect(bobPoints.map((point) => point.id)).toEqual([pointId]);

    // Regression (audit finding 3): the proposer must see the shared point
    // exactly once, not once per linked seller.
    const alicePoints = await repo.listBySeller(alice);
    expect(alicePoints.map((point) => point.id)).toEqual([pointId]);
  });

  it('returns approved points only, ordered by name', async () => {
    const seller = await seedSeller();
    await seedPoint(seller, { name: 'Zulu Wharf', status: 'approved' });
    await seedPoint(seller, { name: 'Alpha Wharf', status: 'approved' });
    await seedPoint(seller, { name: 'Middle Wharf', status: 'proposed' });

    const points = await repo.listApprovedPoints();
    const names = points.map((point) => point.name);
    expect(names).toEqual(['Alpha Wharf', 'Zulu Wharf']);
  });

  it('paginates newest-first with a keyset cursor and filters by status', async () => {
    const seller = await seedSeller();
    const oldest = await seedPoint(seller, { createdAt: new Date('2026-11-10T00:00:00.000Z') });
    const middle = await seedPoint(seller, { createdAt: new Date('2026-11-15T00:00:00.000Z') });
    const newest = await seedPoint(seller, {
      createdAt: new Date('2026-11-20T00:00:00.000Z'),
      status: 'approved',
    });

    const page1 = await repo.listPoints({ status: undefined, after: undefined, limit: 2 });
    expect(page1.hasMore).toBe(true);
    expect(page1.points.map((point) => point.id)).toEqual([newest, middle]);

    const last = page1.points[page1.points.length - 1];
    if (last === undefined) {
      throw new Error('expected a last row');
    }
    const page2 = await repo.listPoints({
      status: undefined,
      after: { createdAt: last.createdAt, id: last.id },
      limit: 2,
    });
    expect(page2.hasMore).toBe(false);
    expect(page2.points.map((point) => point.id)).toEqual([oldest]);

    const approved = await repo.listPoints({ status: 'approved', after: undefined, limit: 50 });
    expect(approved.points.every((point) => point.status === 'approved')).toBe(true);
    expect(approved.points.map((point) => point.id)).toEqual([newest]);
  });

  it('gets one point by id', async () => {
    const seller = await seedSeller();
    const pointId = await seedPoint(seller);

    const found = await repo.getPoint(pointId);
    expect(found?.id).toBe(pointId);
    expect(found?.status).toBe('proposed');

    await expect(repo.getPoint(randomUUID())).resolves.toBeUndefined();
  });

  it('lists linked sellers with their display name in confirmation order', async () => {
    const seller = await seedSeller();
    const pointId = await seedPoint(seller, { status: 'approved' });

    await db.insert(schema.sellerPickupPoints).values({
      sellerAccountId: seller,
      pickupPointId: pointId,
      permissionConfirmedAt: new Date('2026-11-21T00:00:00.000Z'),
      confirmedBy: 'fake_user_zee',
      evidenceNote: null,
    });
    const other = await seedSeller();
    await db.insert(schema.sellerPickupPoints).values({
      sellerAccountId: other,
      pickupPointId: pointId,
      permissionConfirmedAt: new Date('2026-11-22T00:00:00.000Z'),
      confirmedBy: 'fake_user_zee',
      evidenceNote: 'shared berth agreement',
    });

    const links = await repo.listLinkedSellers(pointId);
    expect(links.map((link) => link.displayName)).toEqual(['IT Fisher', 'IT Fisher']);
    expect(links[0]?.permissionConfirmedAt.toISOString()).toBe('2026-11-21T00:00:00.000Z');
    expect(links[1]?.evidenceNote).toBe('shared berth agreement');
    expect(links.every((link) => link.confirmedBy === 'fake_user_zee')).toBe(true);
  });

  it('checks seller existence', async () => {
    const seller = await seedSeller();

    await expect(repo.sellerExists(seller)).resolves.toBe(true);
    await expect(repo.sellerExists(randomUUID())).resolves.toBe(false);
  });

  it('moves status conditionally and returns undefined on a stale status', async () => {
    const seller = await seedSeller();
    const pointId = await seedPoint(seller, { createdAt: new Date('2026-11-10T00:00:00.000Z') });

    const inactive = await repo.transitionStatus(pointId, 'proposed', 'inactive');
    expect(inactive?.status).toBe('inactive');
    if (inactive === undefined) {
      throw new Error('expected transitioned row');
    }
    expect(inactive.updatedAt.getTime()).toBeGreaterThan(inactive.createdAt.getTime());

    const stale = await repo.transitionStatus(pointId, 'proposed', 'inactive');
    expect(stale).toBeUndefined();

    const persisted = await repo.getPoint(pointId);
    expect(persisted?.status).toBe('inactive');
  });

  it('approves atomically: status flip, evidence and proposer link together', async () => {
    const seller = await seedSeller();
    const pointId = await seedPoint(seller);
    const before = new Date('2026-11-20T00:00:00.000Z');
    await db
      .update(schema.pickupPoints)
      .set({ updatedAt: before })
      .where(eq(schema.pickupPoints.id, pointId));

    const approved = await repo.approvePoint({
      id: pointId,
      evidence: 'marina manager email on file',
      confirmedBy: 'fake_user_zee',
    });
    expect(approved?.point.status).toBe('approved');
    expect(approved?.point.permissionEvidence).toBe('marina manager email on file');
    if (approved === undefined) {
      throw new Error('expected approved point');
    }
    expect(approved.point.updatedAt.getTime()).toBeGreaterThan(before.getTime());
    expect(approved.link.sellerAccountId).toBe(seller);
    expect(approved.link.evidenceNote).toBeNull();

    const links = await repo.listLinkedSellers(pointId);
    expect(links).toHaveLength(1);
    expect(links[0]?.sellerAccountId).toBe(seller);

    const again = await repo.approvePoint({
      id: pointId,
      evidence: 'again',
      confirmedBy: 'fake_user_zee',
    });
    expect(again).toBeUndefined();

    const persisted = await repo.getPoint(pointId);
    expect(persisted?.status).toBe('approved');
    expect(persisted?.permissionEvidence).toBe('marina manager email on file');
    expect(await repo.listLinkedSellers(pointId)).toHaveLength(1);
  });

  it('lets exactly one of two concurrent approvals win and leaves one link row (A-03)', async () => {
    const seller = await seedSeller();
    const pointId = await seedPoint(seller);

    const results = await Promise.all([
      repo.approvePoint({ id: pointId, evidence: 'first', confirmedBy: 'fake_user_zee' }),
      repo.approvePoint({ id: pointId, evidence: 'second', confirmedBy: 'fake_user_zee' }),
    ]);
    const winners = results.filter((result) => result !== undefined);
    expect(winners).toHaveLength(1);

    const persisted = await repo.getPoint(pointId);
    expect(persisted?.status).toBe('approved');
    expect(persisted?.permissionEvidence).toBe(winners[0]?.point.permissionEvidence);
    expect(await repo.listLinkedSellers(pointId)).toHaveLength(1);
  });

  it('creates links and reports duplicates via the unique index', async () => {
    const seller = await seedSeller();
    const pointId = await seedPoint(seller, { status: 'approved' });

    const created = await repo.createLink({
      sellerAccountId: seller,
      pickupPointId: pointId,
      confirmedBy: 'fake_user_zee',
      evidenceNote: 'first',
    });
    expect(created.status).toBe('created');

    const duplicate = await repo.createLink({
      sellerAccountId: seller,
      pickupPointId: pointId,
      confirmedBy: 'fake_user_zee',
      evidenceNote: 'second',
    });
    expect(duplicate.status).toBe('duplicate');
    expect(await repo.listLinkedSellers(pointId)).toHaveLength(1);
  });

  it('relies on the database to refuse duplicate links and long names', async () => {
    const seller = await seedSeller();
    const pointId = await seedPoint(seller, { status: 'approved' });

    await db.insert(schema.sellerPickupPoints).values({
      sellerAccountId: seller,
      pickupPointId: pointId,
      permissionConfirmedAt: new Date(),
      confirmedBy: 'fake_user_zee',
      evidenceNote: null,
    });
    // drizzle wraps the pg error: the constraint detail lives in the cause.
    await expect(
      db.insert(schema.sellerPickupPoints).values({
        sellerAccountId: seller,
        pickupPointId: pointId,
        permissionConfirmedAt: new Date(),
        confirmedBy: 'fake_user_zee',
        evidenceNote: null,
      }),
    ).rejects.toSatisfy((error: unknown) => {
      const cause = error instanceof Error ? error.cause : undefined;
      return (
        cause instanceof Error && cause.message.includes('seller_pickup_points_seller_point_unique')
      );
    });

    await expect(
      db.insert(schema.pickupPoints).values({
        name: 'x'.repeat(121),
        address: '1 Wyvernleigh Cl, Manly QLD 4179',
        proposedBySellerAccountId: seller,
      }),
    ).rejects.toSatisfy((error: unknown) => {
      const cause = error instanceof Error ? error.cause : undefined;
      return cause instanceof Error && cause.message.includes('pickup_points_name_bounds');
    });
  });
});
