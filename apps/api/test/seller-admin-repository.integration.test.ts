import { config as loadDotenv } from 'dotenv';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';

import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import * as schema from '../src/db/schema.js';
import { SellerAdminRepository } from '../src/repositories/seller-admin-repository.js';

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

describeWithDb('SellerAdminRepository (real Postgres)', () => {
  let pool: Pool;
  let repo: SellerAdminRepository;

  beforeAll(async () => {
    pool = new Pool({ connectionString: TEST_DATABASE_URL, max: 5 });
    // Ordering tests need a clean table; the disposable test database is
    // truncated here, so integration files must run sequentially
    // (vitest --fileParallelism=false).
    await pool.query(
      'TRUNCATE TABLE seller_documents, seller_members, seller_accounts, users CASCADE',
    );
    const db = drizzle(pool, { schema });
    await migrate(db, { migrationsFolder: resolve(import.meta.dirname, '../drizzle') });
    repo = new SellerAdminRepository(db);
  });

  afterAll(async () => {
    await pool.end();
  });

  async function seedSeller(
    status: (typeof schema.sellerStatus.enumValues)[number],
    createdAt: Date,
  ): Promise<{ id: string; legalName: string }> {
    const db = drizzle(pool, { schema });
    const row = inserted(
      await db
        .insert(schema.sellerAccounts)
        .values({
          abn: `it-abn-${randomUUID()}`,
          legalName: `IT Fisher ${randomUUID()}`,
          displayName: 'IT Fisher',
          primaryMethod: 'line',
          status,
          createdAt,
        })
        .returning({ id: schema.sellerAccounts.id, legalName: schema.sellerAccounts.legalName }),
    );
    return row;
  }

  it('paginates sellers newest-first with a keyset cursor', async () => {
    const oldest = await seedSeller('draft', new Date('2026-11-10T00:00:00.000Z'));
    const middle = await seedSeller('pending', new Date('2026-11-15T00:00:00.000Z'));
    const newest = await seedSeller('approved', new Date('2026-11-20T00:00:00.000Z'));

    const page1 = await repo.listSellers({ status: undefined, after: undefined, limit: 2 });
    expect(page1.hasMore).toBe(true);
    expect(page1.sellers.map((seller) => seller.id)).toEqual([newest.id, middle.id]);

    const last = page1.sellers[page1.sellers.length - 1];
    if (last === undefined) {
      throw new Error('expected a last row');
    }
    const page2 = await repo.listSellers({
      status: undefined,
      after: { createdAt: last.createdAt, id: last.id },
      limit: 2,
    });
    expect(page2.hasMore).toBe(false);
    expect(page2.sellers.map((seller) => seller.id)).toEqual([oldest.id]);
  });

  it('breaks createdAt ties by id descending', async () => {
    const at = new Date('2026-11-21T00:00:00.000Z');
    const a = await seedSeller('draft', at);
    const b = await seedSeller('draft', at);

    const page = await repo.listSellers({ status: 'draft', after: undefined, limit: 50 });
    const mine = page.sellers.map((seller) => seller.id).filter((id) => id === a.id || id === b.id);
    const expected = [a.id, b.id].sort().reverse();
    expect(mine).toEqual(expected);
  });

  it('filters by status', async () => {
    const pending = await seedSeller('pending', new Date('2026-11-22T00:00:00.000Z'));
    const approved = await seedSeller('approved', new Date('2026-11-22T01:00:00.000Z'));

    const page = await repo.listSellers({ status: 'pending', after: undefined, limit: 50 });
    expect(page.sellers.every((seller) => seller.status === 'pending')).toBe(true);
    expect(page.sellers.map((seller) => seller.id)).toContain(pending.id);
    expect(page.sellers.map((seller) => seller.id)).not.toContain(approved.id);
  });

  it('gets one seller by id', async () => {
    const seeded = await seedSeller('pending', new Date('2026-11-23T00:00:00.000Z'));

    const found = await repo.getSeller(seeded.id);
    expect(found?.id).toBe(seeded.id);
    expect(found?.status).toBe('pending');

    await expect(repo.getSeller(randomUUID())).resolves.toBeUndefined();
  });

  it('lists only the requested seller documents', async () => {
    const db = drizzle(pool, { schema });
    const owner = await seedSeller('pending', new Date('2026-11-24T00:00:00.000Z'));
    const other = await seedSeller('pending', new Date('2026-11-24T01:00:00.000Z'));

    const insertDocument = (
      sellerAccountId: string,
      kind: (typeof schema.sellerDocumentKind.enumValues)[number],
    ) =>
      db
        .insert(schema.sellerDocuments)
        .values({
          sellerAccountId,
          kind,
          storageKey: `docs/${randomUUID()}.pdf`,
          mime: 'application/pdf',
          sizeBytes: 1024,
          checksum: 'abc',
          validUntil: new Date('2027-01-01T00:00:00.000Z'),
          uploadedBy: 'fake_user_sam',
        })
        .returning({ id: schema.sellerDocuments.id });

    const own = inserted(await insertDocument(owner.id, 'fishing_authority'));
    await insertDocument(other.id, 'fisher_licence');

    const documents = await repo.listDocuments(owner.id);
    expect(documents.map((document) => document.id)).toEqual([own.id]);
  });

  it('gets one document only when the seller owns it', async () => {
    const db = drizzle(pool, { schema });
    const owner = await seedSeller('pending', new Date('2026-11-24T02:00:00.000Z'));
    const other = await seedSeller('pending', new Date('2026-11-24T03:00:00.000Z'));

    const own = inserted(
      await db
        .insert(schema.sellerDocuments)
        .values({
          sellerAccountId: owner.id,
          kind: 'fishing_authority',
          storageKey: `docs/${randomUUID()}.pdf`,
          mime: 'application/pdf',
          sizeBytes: 1024,
          checksum: 'abc',
          validUntil: new Date('2027-01-01T00:00:00.000Z'),
          uploadedBy: 'fake_user_sam',
        })
        .returning({ id: schema.sellerDocuments.id }),
    );

    const found = await repo.getDocument(owner.id, own.id);
    expect(found?.id).toBe(own.id);
    expect(found?.kind).toBe('fishing_authority');

    await expect(repo.getDocument(other.id, own.id)).resolves.toBeUndefined();
    await expect(repo.getDocument(owner.id, randomUUID())).resolves.toBeUndefined();
  });

  it('moves a seller through the approved transitions with conditional updates', async () => {
    const seeded = await seedSeller('pending', new Date('2026-11-25T00:00:00.000Z'));

    const approved = await repo.transitionStatus(seeded.id, 'pending', 'approved', 'fake_user_zee');
    expect(approved?.status).toBe('approved');
    expect(approved?.approvedBy).toBe('fake_user_zee');
    expect(approved?.approvedAt).toBeInstanceOf(Date);
    if (approved === undefined) {
      throw new Error('expected approved row');
    }
    expect(approved.updatedAt.getTime()).toBeGreaterThan(approved.createdAt.getTime());

    const persisted = await repo.getSeller(seeded.id);
    expect(persisted?.status).toBe('approved');
    expect(persisted?.approvedBy).toBe('fake_user_zee');

    const paused = await repo.transitionStatus(seeded.id, 'approved', 'paused', undefined);
    expect(paused?.status).toBe('paused');
    expect(paused?.approvedBy).toBe('fake_user_zee');

    const resumed = await repo.transitionStatus(seeded.id, 'paused', 'approved', undefined);
    expect(resumed?.status).toBe('approved');
  });

  it('returns undefined when the expected current status no longer matches', async () => {
    const seeded = await seedSeller('pending', new Date('2026-11-26T00:00:00.000Z'));
    await repo.transitionStatus(seeded.id, 'pending', 'rejected', undefined);

    const staleApprove = await repo.transitionStatus(
      seeded.id,
      'pending',
      'approved',
      'fake_user_zee',
    );
    expect(staleApprove).toBeUndefined();

    const persisted = await repo.getSeller(seeded.id);
    expect(persisted?.status).toBe('rejected');
    expect(persisted?.approvedBy).toBeNull();
  });

  it('lets exactly one of two concurrent seller transitions win (A-03)', async () => {
    const seeded = await seedSeller('pending', new Date('2026-11-27T00:00:00.000Z'));

    const results = await Promise.all([
      repo.transitionStatus(seeded.id, 'pending', 'approved', 'fake_user_zee'),
      repo.transitionStatus(seeded.id, 'pending', 'rejected', undefined),
    ]);
    const winners = results.filter((result) => result !== undefined);
    expect(winners).toHaveLength(1);

    const persisted = await repo.getSeller(seeded.id);
    expect(persisted?.status).toBe(winners[0]?.status);
    if (persisted?.status === 'approved') {
      expect(persisted.approvedBy).toBe('fake_user_zee');
    } else {
      expect(persisted?.approvedBy).toBeNull();
    }
  });

  it('relies on the database enum to refuse out-of-range status values', async () => {
    await expect(
      pool.query(
        "INSERT INTO seller_accounts (abn, legal_name, display_name, primary_method, status) VALUES ($1, 'Raw Legal', 'Raw', 'line', 'bogus')",
        [`raw-${randomUUID()}`],
      ),
    ).rejects.toSatisfy((error: unknown) => {
      const text = error instanceof Error ? error.message : String(error);
      return text.includes('seller_status');
    });
  });
});
