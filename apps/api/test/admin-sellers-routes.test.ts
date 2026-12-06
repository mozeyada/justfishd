import { describe, expect, it } from 'vitest';

import { FakeAuditWriter } from '../src/adapters/fake-audit-writer.js';
import { FakeStorageProvider } from '../src/adapters/fake-storage-provider.js';
import { buildApp } from '../src/app.js';
import type { BuildAppOptions } from '../src/app.js';
import type { Env } from '../src/env.js';
import type {
  SellerAccountRow,
  SellerDocumentRow,
} from '../src/repositories/seller-admin-repository.js';
import { SellerAdminService } from '../src/services/seller-admin-service.js';
import type { SellerAdminRepositoryPort } from '../src/services/seller-admin-service.js';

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

const samMembership = {
  isApprovedMember: (userId: string) => Promise.resolve(userId === 'fake_user_sam'),
};

const SELLER_ID = '11111111-1111-4111-8111-111111111111';
const DOCUMENT_ID = '22222222-2222-4222-8222-222222222222';

function pendingSellerRow(): SellerAccountRow {
  return {
    id: SELLER_ID,
    abn: '11111111111',
    legalName: 'Test Legal Pty Ltd',
    tradingName: null,
    displayName: 'Test Boats',
    boatName: null,
    port: null,
    primaryMethod: 'line',
    bio: null,
    status: 'pending',
    stripeAccountId: null,
    payoutEnabled: false,
    approvedAt: null,
    approvedBy: null,
    cancelCutoffHours: 24,
    cancelPenaltyCents: 1000n,
    createdAt: new Date('2026-11-20T00:00:00.000Z'),
    updatedAt: new Date('2026-11-20T00:00:00.000Z'),
  };
}

function documentRow(): SellerDocumentRow {
  return {
    id: DOCUMENT_ID,
    sellerAccountId: SELLER_ID,
    vesselId: null,
    kind: 'fishing_authority',
    storageKey: `seller-docs/${DOCUMENT_ID}.pdf`,
    mime: 'application/pdf',
    sizeBytes: 1024,
    checksum: 'abc',
    validUntil: new Date('2027-01-01T00:00:00.000Z'),
    uploadedBy: 'fake_user_sam',
    createdAt: new Date('2026-11-20T00:00:00.000Z'),
    updatedAt: new Date('2026-11-20T00:00:00.000Z'),
  };
}

function stubRepository(
  sellers: SellerAccountRow[],
  documents: SellerDocumentRow[] = [],
): SellerAdminRepositoryPort {
  return {
    listSellers(options) {
      const filtered = sellers.filter(
        (row) => options.status === undefined || row.status === options.status,
      );
      return Promise.resolve({
        sellers: filtered.slice(0, options.limit),
        hasMore: filtered.length > options.limit,
      });
    },
    getSeller(id) {
      return Promise.resolve(sellers.find((row) => row.id === id));
    },
    listDocuments(sellerAccountId) {
      return Promise.resolve(documents.filter((row) => row.sellerAccountId === sellerAccountId));
    },
    getDocument(sellerAccountId, documentId) {
      return Promise.resolve(
        documents.find((row) => row.sellerAccountId === sellerAccountId && row.id === documentId),
      );
    },
    transitionStatus(id, from, to, approvedBy) {
      const index = sellers.findIndex(
        (candidate) => candidate.id === id && candidate.status === from,
      );
      if (index === -1) {
        return Promise.resolve(undefined);
      }
      const current = sellers[index];
      if (current === undefined) {
        return Promise.resolve(undefined);
      }
      const updated: SellerAccountRow = {
        ...current,
        status: to,
        ...(to === 'approved' && approvedBy !== undefined
          ? { approvedAt: new Date(), approvedBy }
          : {}),
      };
      sellers[index] = updated;
      return Promise.resolve(updated);
    },
    updateCancellationPolicy(id, expected, next) {
      const index = sellers.findIndex(
        (candidate) =>
          candidate.id === id &&
          candidate.cancelCutoffHours === expected.cancelCutoffHours &&
          candidate.cancelPenaltyCents === expected.cancelPenaltyCents,
      );
      if (index === -1) {
        return Promise.resolve(undefined);
      }
      const current = sellers[index];
      if (current === undefined) {
        return Promise.resolve(undefined);
      }
      const updated: SellerAccountRow = { ...current, ...next };
      sellers[index] = updated;
      return Promise.resolve(updated);
    },
  };
}

async function buildAdminApp(
  options: BuildAppOptions = {},
): Promise<{ app: Awaited<ReturnType<typeof buildApp>>; audit: FakeAuditWriter }> {
  const audit = new FakeAuditWriter();
  const repository = stubRepository([pendingSellerRow()]);
  const app = await buildApp(env, {
    sellerMembership: samMembership,
    auditWriter: audit,
    sellerAdminService: new SellerAdminService(repository, audit, new FakeStorageProvider()),
    ...options,
  });
  return { app, audit };
}

function postPolicy(
  app: Awaited<ReturnType<typeof buildApp>>,
  payload: Record<string, number>,
  sellerId = SELLER_ID,
) {
  return app.inject({
    method: 'POST',
    url: `/v1/admin/sellers/${sellerId}/cancellation-policy`,
    headers: founder,
    payload,
  });
}

describe('admin seller routes authorization', () => {
  it('denies buyers and sellers the founder-only routes', async () => {
    const { app } = await buildAdminApp();

    for (const headers of [buyer, seller]) {
      const list = await app.inject({ method: 'GET', url: '/v1/admin/sellers', headers });
      expect(list.statusCode).toBe(403);
      expect(list.json()).toMatchObject({ code: 'FORBIDDEN' });

      const approve = await app.inject({
        method: 'POST',
        url: `/v1/admin/sellers/${SELLER_ID}/approve`,
        headers,
      });
      expect(approve.statusCode).toBe(403);
      expect(approve.json()).toMatchObject({ code: 'FORBIDDEN' });

      const view = await app.inject({
        method: 'GET',
        url: `/v1/admin/sellers/${SELLER_ID}/documents/${DOCUMENT_ID}/view`,
        headers,
      });
      expect(view.statusCode).toBe(403);
      expect(view.json()).toMatchObject({ code: 'FORBIDDEN' });

      const policy = await app.inject({
        method: 'POST',
        url: `/v1/admin/sellers/${SELLER_ID}/cancellation-policy`,
        headers,
      });
      expect(policy.statusCode).toBe(403);
      expect(policy.json()).toMatchObject({ code: 'FORBIDDEN' });
    }

    await app.close();
  });

  it('rejects unauthenticated requests before the role check', async () => {
    const { app } = await buildAdminApp();

    const list = await app.inject({ method: 'GET', url: '/v1/admin/sellers' });
    expect(list.statusCode).toBe(401);
    expect(list.json()).toMatchObject({ code: 'UNAUTHORIZED' });

    await app.close();
  });
});

describe('admin seller routes', () => {
  it('lists sellers for a founder', async () => {
    const { app } = await buildAdminApp();

    const res = await app.inject({ method: 'GET', url: '/v1/admin/sellers', headers: founder });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      sellers: [
        {
          id: SELLER_ID,
          status: 'pending',
          primaryMethod: 'line',
          cancelCutoffHours: 24,
          cancelPenaltyCents: 1000,
          createdAt: '2026-11-20T00:00:00.000Z',
        },
      ],
      nextCursor: null,
    });

    await app.close();
  });

  it('filters by status and rejects an invalid status value', async () => {
    const { app } = await buildAdminApp();

    const filtered = await app.inject({
      method: 'GET',
      url: '/v1/admin/sellers?status=approved',
      headers: founder,
    });
    expect(filtered.statusCode).toBe(200);
    expect(filtered.json()).toMatchObject({ sellers: [], nextCursor: null });

    const invalid = await app.inject({
      method: 'GET',
      url: '/v1/admin/sellers?status=bogus',
      headers: founder,
    });
    expect(invalid.statusCode).toBe(400);
    expect(invalid.json()).toMatchObject({ code: 'VALIDATION_FAILED' });

    await app.close();
  });

  it('returns the seller detail, 404 for unknown, 400 for a malformed id', async () => {
    const { app } = await buildAdminApp();

    const detail = await app.inject({
      method: 'GET',
      url: `/v1/admin/sellers/${SELLER_ID}`,
      headers: founder,
    });
    expect(detail.statusCode).toBe(200);
    expect(detail.json()).toMatchObject({
      id: SELLER_ID,
      bio: null,
      payoutEnabled: false,
      documents: [],
    });

    const missing = await app.inject({
      method: 'GET',
      url: '/v1/admin/sellers/99999999-9999-4999-8999-999999999999',
      headers: founder,
    });
    expect(missing.statusCode).toBe(404);
    expect(missing.json()).toMatchObject({ code: 'NOT_FOUND' });

    const malformed = await app.inject({
      method: 'GET',
      url: '/v1/admin/sellers/not-a-uuid',
      headers: founder,
    });
    expect(malformed.statusCode).toBe(400);
    expect(malformed.json()).toMatchObject({ code: 'VALIDATION_FAILED' });

    await app.close();
  });

  it('redirects a founder to a five-minute signed url and audits the view', async () => {
    const audit = new FakeAuditWriter();
    const repository = stubRepository([pendingSellerRow()], [documentRow()]);
    const app = await buildApp(env, {
      sellerMembership: samMembership,
      auditWriter: audit,
      sellerAdminService: new SellerAdminService(repository, audit, new FakeStorageProvider()),
    });

    const res = await app.inject({
      method: 'GET',
      url: `/v1/admin/sellers/${SELLER_ID}/documents/${DOCUMENT_ID}/view`,
      headers: founder,
    });
    expect(res.statusCode).toBe(302);
    expect(res.headers.location).toBe(
      `https://storage.invalid/seller-docs/${DOCUMENT_ID}.pdf?ttl=300`,
    );
    expect(res.headers['cache-control']).toBe('no-store');

    const actions = audit.entries.filter((entry) => entry.action === 'seller_document_viewed');
    expect(actions).toHaveLength(1);
    expect(actions[0]).toMatchObject({
      actorId: 'fake_user_zee',
      role: 'founder',
      entityType: 'seller_document',
      entityId: DOCUMENT_ID,
    });

    await app.close();
  });

  it('returns 404 when the seller has no such document and audits nothing', async () => {
    const { app, audit } = await buildAdminApp();

    const res = await app.inject({
      method: 'GET',
      url: `/v1/admin/sellers/${SELLER_ID}/documents/99999999-9999-4999-8999-999999999999/view`,
      headers: founder,
    });
    expect(res.statusCode).toBe(404);
    expect(res.json()).toMatchObject({ code: 'NOT_FOUND' });

    expect(audit.entries.filter((entry) => entry.action === 'seller_document_viewed')).toHaveLength(
      0,
    );

    await app.close();
  });

  it('approves a pending seller and audits gate plus action', async () => {
    const { app, audit } = await buildAdminApp();

    const res = await app.inject({
      method: 'POST',
      url: `/v1/admin/sellers/${SELLER_ID}/approve`,
      headers: founder,
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ id: SELLER_ID, status: 'approved' });

    const actions = audit.entries.filter((entry) => entry.action.startsWith('seller_'));
    expect(actions).toHaveLength(1);
    expect(actions[0]).toMatchObject({
      actorId: 'fake_user_zee',
      role: 'founder',
      action: 'seller_approved',
      entityType: 'seller_account',
      entityId: SELLER_ID,
      before: { status: 'pending' },
      after: { status: 'approved' },
    });

    await app.close();
  });

  it('refuses an invalid transition with the typed error', async () => {
    const { app } = await buildAdminApp();

    const res = await app.inject({
      method: 'POST',
      url: `/v1/admin/sellers/${SELLER_ID}/pause`,
      headers: founder,
    });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ code: 'INVALID_SELLER_STATUS_TRANSITION' });

    await app.close();
  });

  it('lets a founder change the cancellation policy and audits it (F-1)', async () => {
    const { app, audit } = await buildAdminApp();

    const res = await postPolicy(app, { cancelCutoffHours: 48, cancelPenaltyCents: 2500 });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      id: SELLER_ID,
      cancelCutoffHours: 48,
      cancelPenaltyCents: 2500,
    });

    const actions = audit.entries.filter(
      (entry) => entry.action === 'seller_cancellation_policy_updated',
    );
    expect(actions).toHaveLength(1);
    expect(actions[0]).toMatchObject({
      actorId: 'fake_user_zee',
      entityId: SELLER_ID,
      before: { cancelCutoffHours: 24, cancelPenaltyCents: 1000 },
      after: { cancelCutoffHours: 48, cancelPenaltyCents: 2500 },
    });

    await app.close();
  });

  it('rejects out-of-bounds values and unknown sellers without a policy audit (F-1)', async () => {
    const { app, audit } = await buildAdminApp();

    const bad = await postPolicy(app, { cancelCutoffHours: 73, cancelPenaltyCents: 1000 });
    expect(bad.statusCode).toBe(400);
    expect(bad.json()).toMatchObject({ code: 'VALIDATION_FAILED' });

    const missing = await postPolicy(
      app,
      { cancelCutoffHours: 48, cancelPenaltyCents: 2500 },
      '99999999-9999-4999-8999-999999999999',
    );
    expect(missing.statusCode).toBe(404);
    expect(missing.json()).toMatchObject({ code: 'NOT_FOUND' });

    expect(
      audit.entries.filter((entry) => entry.action === 'seller_cancellation_policy_updated'),
    ).toHaveLength(0);

    await app.close();
  });

  it('validates the reject reason body', async () => {
    const { app } = await buildAdminApp();

    const missing = await app.inject({
      method: 'POST',
      url: `/v1/admin/sellers/${SELLER_ID}/reject`,
      headers: founder,
      payload: {},
    });
    expect(missing.statusCode).toBe(400);
    expect(missing.json()).toMatchObject({ code: 'VALIDATION_FAILED' });

    const tooLong = await app.inject({
      method: 'POST',
      url: `/v1/admin/sellers/${SELLER_ID}/reject`,
      headers: founder,
      payload: { reason: 'x'.repeat(501) },
    });
    expect(tooLong.statusCode).toBe(400);
    expect(tooLong.json()).toMatchObject({ code: 'VALIDATION_FAILED' });

    await app.close();
  });

  it('rejects unknown keys in founder action bodies (A-05)', async () => {
    const { app } = await buildAdminApp();

    for (const [url, payload] of [
      [`/v1/admin/sellers/${SELLER_ID}/reject`, { reason: 'licence unreadable', force: true }],
      [`/v1/admin/sellers/${SELLER_ID}/pause`, { reason: 'boat in dry dock', status: 'paused' }],
    ] as const) {
      const res = await app.inject({ method: 'POST', url, headers: founder, payload });
      expect(res.statusCode).toBe(400);
      expect(res.json()).toMatchObject({ code: 'VALIDATION_FAILED' });
    }

    await app.close();
  });

  it('rejects, pauses and resumes through the routes', async () => {
    const { app, audit } = await buildAdminApp();

    const rejected = await app.inject({
      method: 'POST',
      url: `/v1/admin/sellers/${SELLER_ID}/reject`,
      headers: founder,
      payload: { reason: 'licence unreadable' },
    });
    expect(rejected.statusCode).toBe(200);
    expect(rejected.json()).toMatchObject({ status: 'rejected' });

    // A rejected seller cannot be paused; seed a fresh approved seller instead.
    const repository = stubRepository([{ ...pendingSellerRow(), status: 'approved' }]);
    const pauseAudit = new FakeAuditWriter();
    const app2 = await buildApp(env, {
      sellerMembership: samMembership,
      auditWriter: pauseAudit,
      sellerAdminService: new SellerAdminService(repository, pauseAudit, new FakeStorageProvider()),
    });

    const paused = await app2.inject({
      method: 'POST',
      url: `/v1/admin/sellers/${SELLER_ID}/pause`,
      headers: founder,
      payload: { reason: 'boat in dry dock' },
    });
    expect(paused.statusCode).toBe(200);
    expect(paused.json()).toMatchObject({ status: 'paused' });

    const resumed = await app2.inject({
      method: 'POST',
      url: `/v1/admin/sellers/${SELLER_ID}/resume`,
      headers: founder,
    });
    expect(resumed.statusCode).toBe(200);
    expect(resumed.json()).toMatchObject({ status: 'approved' });

    expect(
      pauseAudit.entries
        .filter((entry) => entry.action.startsWith('seller_'))
        .map((entry) => entry.action),
    ).toEqual(['seller_paused', 'seller_resumed']);

    const actions = audit.entries.filter((entry) => entry.action.startsWith('seller_'));
    expect(actions.map((entry) => entry.action)).toEqual(['seller_rejected']);

    await app.close();
    await app2.close();
  });
});
