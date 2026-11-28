import { config as loadDotenv } from 'dotenv';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';

import { and, eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import * as schema from '../src/db/schema.js';
import { PostgresSellerMembershipRepository } from '../src/repositories/seller-membership-repository.js';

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

describeWithDb('PostgresSellerMembershipRepository (real Postgres)', () => {
  let pool: Pool;
  let repo: PostgresSellerMembershipRepository;

  beforeAll(async () => {
    pool = new Pool({ connectionString: TEST_DATABASE_URL, max: 5 });
    const db = drizzle(pool, { schema });
    await migrate(db, { migrationsFolder: resolve(import.meta.dirname, '../drizzle') });
    repo = new PostgresSellerMembershipRepository(db);
  });

  afterAll(async () => {
    await pool.end();
  });

  async function seed(status: (typeof schema.sellerStatus.enumValues)[number]): Promise<string> {
    const db = drizzle(pool, { schema });
    const authSubject = `it-${randomUUID()}`;
    const user = inserted(
      await db
        .insert(schema.users)
        .values({
          authSubject,
          email: `it-${randomUUID()}@example.com`,
          displayName: 'Integration Test User',
        })
        .returning({ id: schema.users.id }),
    );
    const account = inserted(
      await db
        .insert(schema.sellerAccounts)
        .values({
          abn: `it-abn-${randomUUID()}`,
          legalName: 'Integration Test Fisher Pty Ltd',
          displayName: 'IT Fisher',
          primaryMethod: 'line',
          status,
        })
        .returning({ id: schema.sellerAccounts.id }),
    );
    await db.insert(schema.sellerMembers).values({
      userId: user.id,
      sellerAccountId: account.id,
    });
    return authSubject;
  }

  it('grants membership when the account is approved', async () => {
    const authSubject = await seed('approved');
    await expect(repo.isApprovedMember(authSubject)).resolves.toBe(true);
  });

  it.each(['draft', 'pending', 'rejected', 'paused'] as const)(
    'denies membership when the account status is %s',
    async (status) => {
      const authSubject = await seed(status);
      await expect(repo.isApprovedMember(authSubject)).resolves.toBe(false);
    },
  );

  it('denies a user without any membership row', async () => {
    await expect(repo.isApprovedMember(randomUUID())).resolves.toBe(false);
  });

  it('denies when the membership belongs to a different user', async () => {
    const db = drizzle(pool, { schema });
    const memberSubject = `it-${randomUUID()}`;
    const outsiderSubject = `it-${randomUUID()}`;
    const [first] = await db
      .insert(schema.users)
      .values([
        {
          authSubject: memberSubject,
          email: `it-${randomUUID()}@example.com`,
          displayName: 'Member User',
        },
        {
          authSubject: outsiderSubject,
          email: `it-${randomUUID()}@example.com`,
          displayName: 'Outsider User',
        },
      ])
      .returning({ id: schema.users.id });
    const member = inserted([first]);
    const account = inserted(
      await db
        .insert(schema.sellerAccounts)
        .values({
          abn: `it-abn-${randomUUID()}`,
          legalName: 'Integration Test Fisher Pty Ltd',
          displayName: 'IT Fisher',
          primaryMethod: 'line',
          status: 'approved',
        })
        .returning({ id: schema.sellerAccounts.id }),
    );
    await db.insert(schema.sellerMembers).values({
      userId: member.id,
      sellerAccountId: account.id,
    });

    await expect(repo.isApprovedMember(outsiderSubject)).resolves.toBe(false);
    await expect(repo.isApprovedMember(memberSubject)).resolves.toBe(true);
  });

  it('respects DB-level membership de-duplication', async () => {
    const db = drizzle(pool, { schema });
    const user = inserted(
      await db
        .insert(schema.users)
        .values({
          authSubject: `it-${randomUUID()}`,
          email: `it-${randomUUID()}@example.com`,
          displayName: 'Dedup User',
        })
        .returning({ id: schema.users.id }),
    );
    const account = inserted(
      await db
        .insert(schema.sellerAccounts)
        .values({
          abn: `it-abn-${randomUUID()}`,
          legalName: 'Integration Test Fisher Pty Ltd',
          displayName: 'IT Fisher',
          primaryMethod: 'line',
          status: 'approved',
        })
        .returning({ id: schema.sellerAccounts.id }),
    );
    const insert = () =>
      db.insert(schema.sellerMembers).values({ userId: user.id, sellerAccountId: account.id });
    await insert();
    await expect(insert()).rejects.toSatisfy((error: unknown) => {
      const cause = error instanceof Error && 'cause' in error ? error.cause : undefined;
      const text = cause instanceof Error ? cause.message : String(error);
      return text.includes('seller_members_user_seller_unique');
    });

    const count = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(schema.sellerMembers)
      .where(
        and(
          eq(schema.sellerMembers.userId, user.id),
          eq(schema.sellerMembers.sellerAccountId, account.id),
        ),
      );
    expect(inserted(count).n).toBe(1);
  });
});
