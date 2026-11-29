import { config as loadDotenv } from 'dotenv';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';

import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import * as schema from '../src/db/schema.js';
import { SellerDocumentRepository } from '../src/repositories/seller-document-repository.js';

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

describeWithDb('SellerDocumentRepository (real Postgres)', () => {
  let pool: Pool;
  let repo: SellerDocumentRepository;
  let db: ReturnType<typeof drizzle<typeof schema>>;

  beforeAll(async () => {
    pool = new Pool({ connectionString: TEST_DATABASE_URL, max: 5 });
    db = drizzle(pool, { schema });
    await migrate(db, { migrationsFolder: resolve(import.meta.dirname, '../drizzle') });
    repo = new SellerDocumentRepository(db);
  });

  beforeEach(async () => {
    await pool.query('TRUNCATE TABLE seller_documents, seller_accounts CASCADE');
  });

  afterAll(async () => {
    await pool.end();
  });

  async function seedSeller() {
    return inserted(
      await db
        .insert(schema.sellerAccounts)
        .values({
          abn: `it-abn-${randomUUID()}`,
          legalName: `IT Fisher ${randomUUID()}`,
          displayName: 'IT Fisher',
          primaryMethod: 'line',
          status: 'approved',
        })
        .returning(),
    );
  }

  function documentInput(
    overrides: Partial<Parameters<SellerDocumentRepository['create']>[0]> = {},
  ) {
    return {
      sellerAccountId: '',
      kind: 'fishing_authority' as const,
      storageKey: `seller-docs/${randomUUID()}.pdf`,
      mime: 'application/pdf',
      sizeBytes: 2048,
      checksum: 'a'.repeat(64),
      validUntil: new Date('2027-06-01T00:00:00.000Z'),
      uploadedBy: 'fake_user_sam',
      ...overrides,
    };
  }

  it('creates documents and lists them oldest-first for the seller only', async () => {
    const seller = await seedSeller();
    const other = await seedSeller();

    const first = await repo.create(documentInput({ sellerAccountId: seller.id }));
    const second = await repo.create(
      documentInput({
        sellerAccountId: seller.id,
        kind: 'fisher_licence',
        storageKey: `seller-docs/${randomUUID()}.jpg`,
        mime: 'image/jpeg',
      }),
    );
    await repo.create(documentInput({ sellerAccountId: other.id }));

    expect(first).toMatchObject({
      sellerAccountId: seller.id,
      kind: 'fishing_authority',
      sizeBytes: 2048,
      uploadedBy: 'fake_user_sam',
    });

    const listed = await repo.listBySeller(seller.id);
    expect(listed.map((row) => row.id)).toEqual([first.id, second.id]);
    await expect(repo.listBySeller(randomUUID())).resolves.toEqual([]);
  });

  it('refuses documents for a missing seller and negative sizes', async () => {
    await expect(repo.create(documentInput({ sellerAccountId: randomUUID() }))).rejects.toSatisfy(
      (error: unknown) => {
        const cause = error instanceof Error ? error.cause : undefined;
        return cause instanceof Error && cause.message.includes('foreign key');
      },
    );

    const seller = await seedSeller();
    await expect(
      repo.create(documentInput({ sellerAccountId: seller.id, sizeBytes: -1 })),
    ).rejects.toSatisfy((error: unknown) => {
      const cause = error instanceof Error ? error.cause : undefined;
      return (
        cause instanceof Error && cause.message.includes('seller_documents_size_bytes_non_negative')
      );
    });
  });

  it('relies on the database to refuse unknown document kinds', async () => {
    const seller = await seedSeller();
    await expect(
      repo.create(
        documentInput({
          sellerAccountId: seller.id,
          kind: 'marine_radio_cert' as never,
        }),
      ),
    ).rejects.toSatisfy((error: unknown) => {
      const cause = error instanceof Error ? error.cause : undefined;
      return cause instanceof Error && cause.message.includes('seller_document_kind');
    });
  });
});
