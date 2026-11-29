import { describe, expect, it } from 'vitest';

import { sellerEligibilityResponseSchema } from '@justfishd/contracts';

import { FakeAuditWriter } from '../src/adapters/fake-audit-writer.js';
import { buildApp } from '../src/app.js';
import type { Env } from '../src/env.js';
import { SellerEligibilityService } from '../src/services/seller-eligibility-service.js';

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

async function buildEligibilityApp(): Promise<{
  app: Awaited<ReturnType<typeof buildApp>>;
}> {
  const eligibility = new SellerEligibilityService(
    samMembership,
    {
      getStatus: () => Promise.resolve('approved'),
    },
    {
      listBySeller: () =>
        Promise.resolve([
          { kind: 'fishing_authority', validUntil: new Date(Date.now() + 200 * 86_400_000) },
          { kind: 'fisher_licence', validUntil: new Date(Date.now() + 15 * 86_400_000) },
          {
            kind: 'safe_food_accreditation',
            validUntil: new Date(Date.now() + 200 * 86_400_000),
          },
        ]),
    },
  );
  const app = await buildApp(env, {
    sellerMembership: samMembership,
    auditWriter: new FakeAuditWriter(),
    eligibilityService: eligibility,
  });
  return { app };
}

describe('seller eligibility route', () => {
  it('returns the publish-readiness response with document expiry statuses', async () => {
    const { app } = await buildEligibilityApp();

    const res = await app.inject({ method: 'GET', url: '/v1/seller/eligibility', headers: seller });

    expect(res.statusCode).toBe(200);
    const body = sellerEligibilityResponseSchema.parse(res.json());
    expect(body).toMatchObject({
      sellerApproved: true,
      publishAllowed: true,
      blockers: [],
    });
    expect(body.documents).toEqual([
      expect.objectContaining({ kind: 'fishing_authority', status: 'valid' }),
      expect.objectContaining({ kind: 'fisher_licence', status: 'expiring' }),
      expect.objectContaining({ kind: 'safe_food_accreditation', status: 'valid' }),
    ]);

    await app.close();
  });

  it('denies buyers and anonymous callers', async () => {
    const { app } = await buildEligibilityApp();

    const buyerAttempt = await app.inject({
      method: 'GET',
      url: '/v1/seller/eligibility',
      headers: buyer,
    });
    expect(buyerAttempt.statusCode).toBe(403);
    expect(buyerAttempt.json()).toMatchObject({ code: 'FORBIDDEN' });

    const anonymous = await app.inject({ method: 'GET', url: '/v1/seller/eligibility' });
    expect(anonymous.statusCode).toBe(401);

    await app.close();
  });
});
