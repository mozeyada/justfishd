import { describe, expect, it } from 'vitest';

import { buildApp } from '../src/app.js';
import type { AppInstance } from '../src/app.js';
import type { Env } from '../src/env.js';
import { requireRole } from '../src/plugins/require-role.js';
import type { SellerMembershipRepositoryPort } from '../src/services/role-resolver.js';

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
const founder = { authorization: 'Bearer fake_founder_zee' };

// Probe groups mirror how Stage B/C route groups will use requireRole:
// the gate is applied to the scoped instance before its routes are added.
async function buildProbeApp(
  sellerMembership?: SellerMembershipRepositoryPort,
): Promise<AppInstance> {
  const app = await buildApp(env, { sellerMembership });

  await app.register(
    (scope) => {
      requireRole(scope, 'seller');
      scope.get('/probe', () => ({ ok: true as const }));
    },
    { prefix: '/v1/seller' },
  );

  await app.register(
    (scope) => {
      requireRole(scope, 'founder');
      scope.get('/probe', () => ({ ok: true as const }));
    },
    { prefix: '/v1/admin' },
  );

  return app;
}

describe('requireRole denial matrix', () => {
  it('seller gate: buyer denied, seller and founder admitted', async () => {
    const app = await buildProbeApp();

    const buyerRes = await app.inject({ method: 'GET', url: '/v1/seller/probe', headers: buyer });
    expect(buyerRes.statusCode).toBe(403);
    expect(buyerRes.json()).toMatchObject({ code: 'FORBIDDEN' });

    const sellerRes = await app.inject({ method: 'GET', url: '/v1/seller/probe', headers: seller });
    expect(sellerRes.statusCode).toBe(200);
    expect(sellerRes.json()).toEqual({ ok: true });

    const founderRes = await app.inject({
      method: 'GET',
      url: '/v1/seller/probe',
      headers: founder,
    });
    expect(founderRes.statusCode).toBe(200);
    expect(founderRes.json()).toEqual({ ok: true });

    await app.close();
  });

  it('founder gate: buyer and seller denied, founder admitted', async () => {
    const app = await buildProbeApp();

    const buyerRes = await app.inject({ method: 'GET', url: '/v1/admin/probe', headers: buyer });
    expect(buyerRes.statusCode).toBe(403);
    expect(buyerRes.json()).toMatchObject({ code: 'FORBIDDEN' });

    const sellerRes = await app.inject({ method: 'GET', url: '/v1/admin/probe', headers: seller });
    expect(sellerRes.statusCode).toBe(403);
    expect(sellerRes.json()).toMatchObject({ code: 'FORBIDDEN' });

    const founderRes = await app.inject({
      method: 'GET',
      url: '/v1/admin/probe',
      headers: founder,
    });
    expect(founderRes.statusCode).toBe(200);
    expect(founderRes.json()).toEqual({ ok: true });

    await app.close();
  });

  it('unauthenticated requests are rejected before the role check', async () => {
    const app = await buildProbeApp();

    const noToken = await app.inject({ method: 'GET', url: '/v1/seller/probe' });
    expect(noToken.statusCode).toBe(401);
    expect(noToken.json()).toMatchObject({ code: 'UNAUTHORIZED' });

    const badToken = await app.inject({
      method: 'GET',
      url: '/v1/admin/probe',
      headers: { authorization: 'Bearer fake_nobody' },
    });
    expect(badToken.statusCode).toBe(401);
    expect(badToken.json()).toMatchObject({ code: 'UNAUTHORIZED' });

    await app.close();
  });

  it('an empty founder allow-list denies everyone the founder gate', async () => {
    const noFoundersApp = await buildApp({ ...env, FOUNDER_ALLOWLIST: undefined });
    await noFoundersApp.register(
      (scope) => {
        requireRole(scope, 'founder');
        scope.get('/probe', () => ({ ok: true as const }));
      },
      { prefix: '/v1/admin' },
    );

    const res = await noFoundersApp.inject({
      method: 'GET',
      url: '/v1/admin/probe',
      headers: founder,
    });
    expect(res.statusCode).toBe(403);
    expect(res.json()).toMatchObject({ code: 'FORBIDDEN' });

    await noFoundersApp.close();
  });

  it('membership lookup failures surface as internal errors', async () => {
    const failing: SellerMembershipRepositoryPort = {
      isApprovedMember: () => Promise.reject(new Error('db down')),
    };
    const app = await buildProbeApp(failing);

    const res = await app.inject({ method: 'GET', url: '/v1/seller/probe', headers: buyer });
    expect(res.statusCode).toBe(500);
    expect(res.json()).toMatchObject({ code: 'INTERNAL' });

    await app.close();
  });
});
