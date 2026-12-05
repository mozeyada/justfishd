import { describe, expect, it } from 'vitest';

import type { SellerProfileBody } from '@justfishd/contracts';

import { FakeAuditWriter } from '../src/adapters/fake-audit-writer.js';
import { buildApp } from '../src/app.js';
import type { Env } from '../src/env.js';
import type { SellerProfileRow } from '../src/repositories/seller-profile-repository.js';
import { ProfileService } from '../src/services/profile-service.js';
import type { SellerProfileRepositoryPort } from '../src/services/profile-service.js';

const env: Env = {
  DATABASE_URL: 'postgres://justfishd_app:justfishd_app@localhost:5432/justfishd',
  API_PORT: 4000,
  LOG_LEVEL: 'silent',
  NODE_ENV: 'test',
  IDENTITY_PROVIDER: 'fake',
  FOUNDER_ALLOWLIST: 'fake_user_zee',
};

const buyer = { authorization: 'Bearer fake_buyer_alice' };
const seller = { authorization: 'Bearer fake_seller_sam' };

const SELLER_ID = '11111111-1111-4111-8111-111111111111';

const samMembership = {
  isApprovedMember: (userId: string) => Promise.resolve(userId === 'fake_user_sam'),
  getSellerAccountIdByUser: (userId: string) =>
    Promise.resolve(userId === 'fake_user_sam' ? SELLER_ID : undefined),
};

function profileRow(overrides: Partial<SellerProfileRow> = {}): SellerProfileRow {
  return {
    id: SELLER_ID,
    abn: '12345678901',
    legalName: 'Sam Seafoods Pty Ltd',
    tradingName: null,
    displayName: 'Sam Seafoods',
    boatName: null,
    port: null,
    primaryMethod: 'line',
    bio: null,
    status: 'approved',
    stripeAccountId: null,
    payoutEnabled: false,
    approvedAt: new Date('2026-11-20T00:00:00.000Z'),
    approvedBy: 'fake_user_zee',
    cancelCutoffHours: 24,
    cancelPenaltyCents: 1000n,
    createdAt: new Date('2026-11-20T00:00:00.000Z'),
    updatedAt: new Date('2026-11-20T00:00:00.000Z'),
    ...overrides,
  };
}

function body(overrides: Partial<SellerProfileBody> = {}): SellerProfileBody {
  return {
    displayName: 'Sam Seafoods',
    tradingName: null,
    boatName: 'Samurai II',
    port: 'Manly',
    primaryMethod: 'line',
    bio: 'Third-generation fisher',
    cancelCutoffHours: 24,
    cancelPenaltyCents: 1000,
    ...overrides,
  };
}

interface MemoryProfileRepo extends SellerProfileRepositoryPort {
  rows: SellerProfileRow[];
}

function memoryRepo(rows: SellerProfileRow[] = []): MemoryProfileRepo {
  return {
    rows,
    getProfile(sellerAccountId) {
      return Promise.resolve(this.rows.find((row) => row.id === sellerAccountId));
    },
    updateProfile(sellerAccountId, input) {
      const current = this.rows.find((row) => row.id === sellerAccountId);
      if (current === undefined) {
        return Promise.resolve(undefined);
      }
      const row: SellerProfileRow = { ...current, ...input };
      this.rows = this.rows.map((candidate) =>
        candidate.id === sellerAccountId ? row : candidate,
      );
      return Promise.resolve(row);
    },
  };
}

async function buildProfileApp(
  repo: MemoryProfileRepo,
): Promise<Awaited<ReturnType<typeof buildApp>>> {
  return buildApp(env, {
    sellerMembership: samMembership,
    auditWriter: new FakeAuditWriter(),
    profileService: new ProfileService(repo, samMembership),
  });
}

describe('seller profile routes', () => {
  it('returns the own profile with identity fields', async () => {
    const app = await buildProfileApp(memoryRepo([profileRow()]));

    const res = await app.inject({ method: 'GET', url: '/v1/seller/profile', headers: seller });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      displayName: 'Sam Seafoods',
      abn: '12345678901',
      legalName: 'Sam Seafoods Pty Ltd',
      status: 'approved',
      cancelCutoffHours: 24,
      cancelPenaltyCents: 1000,
    });

    await app.close();
  });

  it('updates the seller-editable fields only', async () => {
    const repo = memoryRepo([profileRow()]);
    const app = await buildProfileApp(repo);

    const res = await app.inject({
      method: 'PUT',
      url: '/v1/seller/profile',
      headers: seller,
      payload: body(),
    });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ boatName: 'Samurai II', port: 'Manly' });
    expect(repo.rows[0]?.abn).toBe('12345678901');
    expect(repo.rows[0]?.legalName).toBe('Sam Seafoods Pty Ltd');

    await app.close();
  });

  it('rejects a malformed profile body with a typed 400', async () => {
    const app = await buildProfileApp(memoryRepo([profileRow()]));

    const res = await app.inject({
      method: 'PUT',
      url: '/v1/seller/profile',
      headers: seller,
      payload: { ...body(), cancelCutoffHours: 100 },
    });

    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ code: 'VALIDATION_FAILED' });

    await app.close();
  });

  it('rejects unknown keys in the profile body (A-05)', async () => {
    const app = await buildProfileApp(memoryRepo([profileRow()]));

    const res = await app.inject({
      method: 'PUT',
      url: '/v1/seller/profile',
      headers: seller,
      payload: { ...body(), role: 'founder' },
    });

    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ code: 'VALIDATION_FAILED' });

    await app.close();
  });

  it('denies buyers and anonymous callers', async () => {
    const app = await buildProfileApp(memoryRepo());

    const buyerAttempt = await app.inject({
      method: 'GET',
      url: '/v1/seller/profile',
      headers: buyer,
    });
    expect(buyerAttempt.statusCode).toBe(403);

    const anonymous = await app.inject({ method: 'GET', url: '/v1/seller/profile' });
    expect(anonymous.statusCode).toBe(401);

    await app.close();
  });
});
