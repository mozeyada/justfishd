import { describe, expect, it } from 'vitest';

import { buildApp } from '../src/app.js';
import type { AppInstance, BuildAppOptions } from '../src/app.js';
import { FakeAuditWriter } from '../src/adapters/fake-audit-writer.js';
import type { Env } from '../src/env.js';
import { requireRole } from '../src/plugins/require-role.js';
import type { AuditWriterPort } from '../src/ports/audit-writer.js';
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

// Test double for the TB.1 real repository: grants seller to the fake dev
// seller only, with no database access.
const samMembership: SellerMembershipRepositoryPort = {
  isApprovedMember: (userId) => Promise.resolve(userId === 'fake_user_sam'),
};

// Probe groups mirror how Stage B/C route groups will use requireRole:
// the gate is applied to the scoped instance before its routes are added.
// The real Postgres audit writer is the app default since TB.2; tests inject
// the in-memory fakes (CI has no Postgres).
async function buildProbeApp(options: BuildAppOptions = {}): Promise<AppInstance> {
  const app = await buildApp(env, {
    sellerMembership: samMembership,
    auditWriter: new FakeAuditWriter(),
    ...options,
  });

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
    const noFoundersApp = await buildApp(
      { ...env, FOUNDER_ALLOWLIST: undefined },
      { sellerMembership: samMembership, auditWriter: new FakeAuditWriter() },
    );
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
    const app = await buildProbeApp({ sellerMembership: failing });

    const res = await app.inject({ method: 'GET', url: '/v1/seller/probe', headers: buyer });
    expect(res.statusCode).toBe(500);
    expect(res.json()).toMatchObject({ code: 'INTERNAL' });

    await app.close();
  });
});

describe('founder access audit (TA.4)', () => {
  it('records granted and denied founder-gate attempts', async () => {
    const auditWriter = new FakeAuditWriter();
    const app = await buildProbeApp({ auditWriter });

    await app.inject({ method: 'GET', url: '/v1/admin/probe', headers: buyer });
    await app.inject({ method: 'GET', url: '/v1/admin/probe', headers: seller });
    await app.inject({ method: 'GET', url: '/v1/admin/probe', headers: founder });

    expect(auditWriter.entries).toHaveLength(3);
    expect(auditWriter.entries.map((entry) => entry.action)).toEqual([
      'founder_access_denied',
      'founder_access_denied',
      'founder_access_granted',
    ]);
    expect(auditWriter.entries.map((entry) => entry.actorId)).toEqual([
      'fake_user_alice',
      'fake_user_sam',
      'fake_user_zee',
    ]);
    for (const entry of auditWriter.entries) {
      expect(entry.target).toBe('/v1/admin/probe');
      expect(entry.ip).toBe('127.0.0.1');
      expect(entry.requestId).not.toBe('');
      expect(entry.at).toBeInstanceOf(Date);
    }

    await app.close();
  });

  it('does not audit seller-gate attempts', async () => {
    const auditWriter = new FakeAuditWriter();
    const app = await buildProbeApp({ auditWriter });

    await app.inject({ method: 'GET', url: '/v1/seller/probe', headers: buyer });
    await app.inject({ method: 'GET', url: '/v1/seller/probe', headers: seller });

    expect(auditWriter.entries).toHaveLength(0);

    await app.close();
  });

  it('fails the request when the audit write fails (fail-closed)', async () => {
    const failingWriter: AuditWriterPort = {
      write: () => Promise.reject(new Error('audit store down')),
    };
    const app = await buildProbeApp({ auditWriter: failingWriter });

    const res = await app.inject({ method: 'GET', url: '/v1/admin/probe', headers: founder });
    expect(res.statusCode).toBe(500);
    expect(res.json()).toMatchObject({ code: 'INTERNAL' });

    await app.close();
  });
});

describe('FakeAuditWriter', () => {
  it('keeps only the newest entries up to its capacity', async () => {
    const writer = new FakeAuditWriter(2);
    const entry = (actorId: string) => ({
      actorId,
      actorEmail: `${actorId}@example.com`,
      role: 'buyer' as const,
      action: 'founder_access_denied' as const,
      target: '/v1/admin/probe',
      entityType: null,
      entityId: null,
      before: null,
      after: null,
      requestId: 'req-1',
      ip: '127.0.0.1',
      at: new Date(),
    });

    await writer.write(entry('a'));
    await writer.write(entry('b'));
    await writer.write(entry('c'));

    expect(writer.entries.map((e) => e.actorId)).toEqual(['b', 'c']);
  });
});
