import { describe, expect, it } from 'vitest';

import { AppError } from '@justfishd/contracts';
import type { SellerDocumentKind, SellerStatus } from '@justfishd/domain';

import {
  SellerEligibilityService,
  type SellerAccountResolverPort,
  type SellerDocumentRepositoryPort,
  type SellerStatusRepositoryPort,
} from '../src/services/seller-eligibility-service.js';

const SELLER_ID = '11111111-1111-4111-8111-111111111111';

function daysFromNow(days: number): Date {
  return new Date(Date.now() + days * 86_400_000);
}

function requiredDocuments(): Array<{ kind: SellerDocumentKind; validUntil: Date }> {
  return [
    { kind: 'fishing_authority', validUntil: daysFromNow(200) },
    { kind: 'fisher_licence', validUntil: daysFromNow(15) },
    { kind: 'safe_food_accreditation', validUntil: daysFromNow(200) },
  ];
}

function service(
  overrides: {
    sellerStatus?: SellerStatus;
    missingStatus?: boolean;
    documents?: Array<{ kind: SellerDocumentKind; validUntil: Date }>;
    resolve?: (userId: string) => string | undefined;
  } = {},
): {
  service: SellerEligibilityService;
  membership: SellerAccountResolverPort;
} {
  const membership: SellerAccountResolverPort = {
    getSellerAccountIdByUser: (userId) =>
      Promise.resolve(overrides.resolve === undefined ? SELLER_ID : overrides.resolve(userId)),
  };
  const sellers: SellerStatusRepositoryPort = {
    getStatus: () =>
      Promise.resolve(
        overrides.missingStatus === true ? undefined : (overrides.sellerStatus ?? 'approved'),
      ),
  };
  const documents: SellerDocumentRepositoryPort = {
    listBySeller: () => Promise.resolve(overrides.documents ?? requiredDocuments()),
  };
  return {
    service: new SellerEligibilityService(membership, sellers, documents),
    membership,
  };
}

describe('SellerEligibilityService', () => {
  it('returns readiness with per-document expiry classification', async () => {
    const result = await service().service.get({ userId: 'fake_user_sam' });

    expect(result.sellerApproved).toBe(true);
    expect(result.publishAllowed).toBe(true);
    expect(result.blockers).toEqual([]);
    expect(result.documents).toEqual([
      expect.objectContaining({ kind: 'fishing_authority', status: 'valid' }),
      expect.objectContaining({ kind: 'fisher_licence', status: 'expiring' }),
      expect.objectContaining({ kind: 'safe_food_accreditation', status: 'valid' }),
    ]);
  });

  it('blocks an unapproved seller', async () => {
    const result = await service({ sellerStatus: 'pending' }).service.get({
      userId: 'fake_user_sam',
    });

    expect(result.sellerApproved).toBe(false);
    expect(result.publishAllowed).toBe(false);
    expect(result.blockers).toEqual([{ code: 'seller_not_approved', kind: null }]);
  });

  it('blocks missing and expired required documents', async () => {
    const result = await service({
      documents: [
        { kind: 'fishing_authority', validUntil: daysFromNow(-1) },
        { kind: 'fisher_licence', validUntil: daysFromNow(200) },
      ],
    }).service.get({ userId: 'fake_user_sam' });

    expect(result.blockers).toEqual([
      { code: 'document_expired', kind: 'fishing_authority' },
      { code: 'document_missing', kind: 'safe_food_accreditation' },
    ]);
    expect(result.documents).toEqual([
      expect.objectContaining({ kind: 'fishing_authority', status: 'expired' }),
      expect.objectContaining({ kind: 'fisher_licence', status: 'valid' }),
    ]);
  });

  it('denies by default when the account row is missing', async () => {
    const result = await service({ missingStatus: true }).service.get({
      userId: 'fake_user_sam',
    });

    expect(result.sellerApproved).toBe(false);
    expect(result.blockers).toContainEqual({ code: 'seller_not_approved', kind: null });
  });

  it('returns NOT_FOUND for a user without a seller account', async () => {
    await expect(
      service({ resolve: () => undefined }).service.get({ userId: 'fake_buyer_alice' }),
    ).rejects.toSatisfy(
      (error: unknown) => error instanceof AppError && error.code === 'NOT_FOUND',
    );
  });
});
