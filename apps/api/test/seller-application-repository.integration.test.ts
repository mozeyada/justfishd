import { config as loadDotenv } from 'dotenv';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';

import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { eq } from 'drizzle-orm';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import * as schema from '../src/db/schema.js';
import { SellerApplicationRepository } from '../src/repositories/seller-application-repository.js';
import type { SellerApplicationFields } from '../src/repositories/seller-application-repository.js';
import { PostgresSellerMembershipRepository } from '../src/repositories/seller-membership-repository.js';
import { SellerAdminRepository } from '../src/repositories/seller-admin-repository.js';

loadDotenv({ path: resolve(import.meta.dirname, '../../../.env') });

const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;

const describeWithDb = TEST_DATABASE_URL ? describe : describe.skip;

function randomAbn(): string {
  return String(10_000_000_000 + Math.floor(Math.random() * 1_000_000_000));
}

function application(overrides: Partial<SellerApplicationFields> = {}): SellerApplicationFields {
  return {
    abn: randomAbn(),
    legalName: 'Integration Fisher Pty Ltd',
    displayName: 'Integration Fisher',
    tradingName: null,
    boatName: null,
    port: null,
    primaryMethod: 'line',
    bio: null,
    ...overrides,
  };
}

describeWithDb('SellerApplicationRepository (real Postgres)', () => {
  let pool: Pool;
  let repo: SellerApplicationRepository;
  let membership: PostgresSellerMembershipRepository;
  let admin: SellerAdminRepository;

  beforeAll(async () => {
    pool = new Pool({ connectionString: TEST_DATABASE_URL, max: 5 });
    // Sequential runs only (vitest --fileParallelism=false): each integration
    // file truncates its tables up front.
    await pool.query(
      'TRUNCATE TABLE seller_documents, seller_members, seller_accounts, users CASCADE',
    );
    const db = drizzle(pool, { schema });
    await migrate(db, { migrationsFolder: resolve(import.meta.dirname, '../drizzle') });
    repo = new SellerApplicationRepository(db);
    membership = new PostgresSellerMembershipRepository(db);
    admin = new SellerAdminRepository(db);
  });

  afterAll(async () => {
    await pool.end();
  });

  it('creates the users row, draft account and membership in one transaction', async () => {
    const authSubject = `auth-${randomUUID()}`;
    const result = await repo.createApplication({
      actor: { userId: authSubject, email: 'fisher@example.com' },
      application: application(),
    });
    expect(result.status).toBe('created');
    if (result.status !== 'created') {
      throw new Error('expected created');
    }
    expect(result.row.status).toBe('draft');
    expect(result.row.cancelCutoffHours).toBe(24);
    expect(result.row.cancelPenaltyCents).toBe(1000n);

    const db = drizzle(pool, { schema });
    const users = await db
      .select()
      .from(schema.users)
      .where(eq(schema.users.authSubject, authSubject));
    expect(users).toHaveLength(1);
    expect(users[0]?.displayName).toBe('Integration Fisher');

    const members = await db
      .select()
      .from(schema.sellerMembers)
      .where(eq(schema.sellerMembers.sellerAccountId, result.row.id));
    expect(members).toHaveLength(1);
    expect(members[0]?.userId).toBe(users[0]?.id);
  });

  it('reuses the existing users row when the same auth subject applies again', async () => {
    const authSubject = `auth-${randomUUID()}`;
    const first = await repo.createApplication({
      actor: { userId: authSubject, email: 'fisher@example.com' },
      application: application(),
    });
    expect(first.status).toBe('created');
    if (first.status !== 'created') {
      throw new Error('expected created');
    }

    const second = await repo.createApplication({
      actor: { userId: authSubject, email: 'fisher@example.com' },
      application: application(),
    });
    expect(second.status).toBe('created');
    if (second.status !== 'created') {
      throw new Error('expected created');
    }

    const db = drizzle(pool, { schema });
    const users = await db
      .select()
      .from(schema.users)
      .where(eq(schema.users.authSubject, authSubject));
    expect(users).toHaveLength(1);
  });

  it('maps a duplicate ABN to abn_taken', async () => {
    const fields = application();
    const first = await repo.createApplication({
      actor: { userId: `auth-${randomUUID()}`, email: 'fisher@example.com' },
      application: fields,
    });
    expect(first.status).toBe('created');

    const second = await repo.createApplication({
      actor: { userId: `auth-${randomUUID()}`, email: 'other@example.com' },
      application: { ...fields, legalName: 'Other Fisher Pty Ltd' },
    });
    expect(second.status).toBe('abn_taken');
  });

  it('walks the full lifecycle: draft create, edit, submit, founder approve', async () => {
    const authSubject = `auth-${randomUUID()}`;
    const created = await repo.createApplication({
      actor: { userId: authSubject, email: 'fisher@example.com' },
      application: application(),
    });
    if (created.status !== 'created') {
      throw new Error('expected created');
    }
    const id = created.row.id;

    const updated = await repo.updateApplication(
      id,
      'draft',
      application({ boatName: 'Wave Dancer' }),
    );
    expect(updated.status).toBe('updated');
    if (updated.status !== 'updated') {
      throw new Error('expected updated');
    }
    expect(updated.row.boatName).toBe('Wave Dancer');
    expect(updated.row.status).toBe('draft');

    const submitted = await repo.submitApplication(id, 'draft');
    expect(submitted.status).toBe('submitted');
    if (submitted.status !== 'submitted') {
      throw new Error('expected submitted');
    }
    expect(submitted.row.status).toBe('pending');

    // The founder review (TB.2) approves the pending application; membership
    // resolution then sees the user as an approved seller.
    const approved = await admin.transitionStatus(id, 'pending', 'approved', 'fake_user_zee');
    expect(approved?.status).toBe('approved');

    const own = await repo.getOwnByUser(authSubject);
    expect(own?.status).toBe('approved');
    expect(await membership.isApprovedMember(authSubject)).toBe(true);
    expect(await membership.getSellerAccountIdByUser(authSubject)).toBe(id);
  });

  it('loses a concurrent edit when the status changed underneath', async () => {
    const authSubject = `auth-${randomUUID()}`;
    const created = await repo.createApplication({
      actor: { userId: authSubject, email: 'fisher@example.com' },
      application: application(),
    });
    if (created.status !== 'created') {
      throw new Error('expected created');
    }
    const id = created.row.id;
    await repo.submitApplication(id, 'draft');

    const staleEdit = await repo.updateApplication(id, 'draft', application({ port: 'Southport' }));
    expect(staleEdit.status).toBe('lost');
  });

  it('lets exactly one of two concurrent submissions win', async () => {
    const created = await repo.createApplication({
      actor: { userId: `auth-${randomUUID()}`, email: 'fisher@example.com' },
      application: application(),
    });
    if (created.status !== 'created') {
      throw new Error('expected created');
    }
    const id = created.row.id;

    const [first, second] = await Promise.all([
      repo.submitApplication(id, 'draft'),
      repo.submitApplication(id, 'draft'),
    ]);
    const statuses = [first.status, second.status].sort();
    expect(statuses).toEqual(['lost', 'submitted']);
  });

  it('resubmits a rejected application', async () => {
    const created = await repo.createApplication({
      actor: { userId: `auth-${randomUUID()}`, email: 'fisher@example.com' },
      application: application(),
    });
    if (created.status !== 'created') {
      throw new Error('expected created');
    }
    const id = created.row.id;
    await repo.submitApplication(id, 'draft');
    await admin.transitionStatus(id, 'pending', 'rejected', undefined);

    const resubmitted = await repo.submitApplication(id, 'rejected');
    expect(resubmitted.status).toBe('submitted');
    if (resubmitted.status !== 'submitted') {
      throw new Error('expected submitted');
    }
    expect(resubmitted.row.status).toBe('pending');
  });
});
