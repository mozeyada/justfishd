import { describe, expect, it } from 'vitest';

import { AppError, type SellerProfileBody } from '@justfishd/contracts';

import type { SellerProfileRow } from '../src/repositories/seller-profile-repository.js';
import {
  ProfileService,
  type SellerAccountResolverPort,
  type SellerProfileRepositoryPort,
} from '../src/services/profile-service.js';

const SELLER_ID = '11111111-1111-4111-8111-111111111111';

const samMembership: SellerAccountResolverPort = {
  getSellerAccountIdByUser: (userId) =>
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

function service(repo: MemoryProfileRepo): ProfileService {
  return new ProfileService(repo, samMembership);
}

describe('ProfileService', () => {
  it('returns the own profile with ABN, legal name and status', async () => {
    const repo = memoryRepo([profileRow()]);

    const result = await service(repo).getOwn('fake_user_sam');

    expect(result).toMatchObject({
      displayName: 'Sam Seafoods',
      abn: '12345678901',
      legalName: 'Sam Seafoods Pty Ltd',
      status: 'approved',
      cancelCutoffHours: 24,
      cancelPenaltyCents: 1000,
    });
  });

  it('updates only the seller-editable fields, leaving the founder-set policy untouched (F-1)', async () => {
    const repo = memoryRepo([profileRow({ cancelCutoffHours: 48, cancelPenaltyCents: 2500n })]);

    const result = await service(repo).update('fake_user_sam', body());

    expect(result).toMatchObject({
      boatName: 'Samurai II',
      port: 'Manly',
      bio: 'Third-generation fisher',
      cancelCutoffHours: 48,
      cancelPenaltyCents: 2500,
    });
    expect(repo.rows[0]).toMatchObject({
      abn: '12345678901',
      legalName: 'Sam Seafoods Pty Ltd',
      cancelCutoffHours: 48,
      cancelPenaltyCents: 2500n,
    });
  });

  it('refuses profile access for a user without a seller account', async () => {
    await expect(service(memoryRepo()).getOwn('fake_buyer_alice')).rejects.toSatisfy(
      (error: unknown) => error instanceof AppError && error.code === 'NOT_FOUND',
    );
    await expect(service(memoryRepo()).update('fake_buyer_alice', body())).rejects.toSatisfy(
      (error: unknown) => error instanceof AppError && error.code === 'NOT_FOUND',
    );
  });

  it('reports a missing seller account row as NOT_FOUND', async () => {
    await expect(service(memoryRepo()).getOwn('fake_user_sam')).rejects.toSatisfy(
      (error: unknown) => error instanceof AppError && error.code === 'NOT_FOUND',
    );
  });
});
