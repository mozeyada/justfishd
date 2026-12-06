import { describe, expect, it } from 'vitest';

import { FakeAuditWriter } from '../src/adapters/fake-audit-writer.js';
import { buildApp } from '../src/app.js';
import type { Env } from '../src/env.js';
import type {
  SellerApplicationRepositoryPort,
  SellerApplicationRow,
} from '../src/repositories/seller-application-repository.js';
import { SellerApplicationService } from '../src/services/seller-application-service.js';

const env: Env = {
  DATABASE_URL: 'postgres://justfishd_app:justfishd_app@localhost:5432/justfishd',
  API_PORT: 4000,
  LOG_LEVEL: 'silent',
  NODE_ENV: 'test',
  IDENTITY_PROVIDER: 'fake',
  FOUNDER_ALLOWLIST: 'fake_user_zee',
};

const buyer = { authorization: 'Bearer fake_buyer_alice' };
const founder = { authorization: 'Bearer fake_founder_zee' };

const SELLER_ID = '11111111-1111-4111-8111-111111111111';

function applicationBody(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    abn: '12345678901',
    legalName: 'Salty Sue Pty Ltd',
    displayName: 'Salty Sue',
    tradingName: null,
    boatName: 'The Herring',
    port: 'Manly',
    primaryMethod: 'net',
    bio: 'Third-generation fisher.',
    ...overrides,
  };
}

function row(overrides: Partial<SellerApplicationRow> = {}): SellerApplicationRow {
  return {
    id: SELLER_ID,
    abn: '12345678901',
    legalName: 'Salty Sue Pty Ltd',
    tradingName: null,
    displayName: 'Salty Sue',
    boatName: null,
    port: null,
    primaryMethod: 'net',
    bio: null,
    status: 'draft',
    stripeAccountId: null,
    payoutEnabled: false,
    approvedAt: null,
    approvedBy: null,
    cancelCutoffHours: 24,
    cancelPenaltyCents: 1000n,
    createdAt: new Date('2026-11-20T00:00:00.000Z'),
    updatedAt: new Date('2026-11-20T00:00:00.000Z'),
    ...overrides,
  };
}

async function buildApplicationApp(): Promise<{
  app: Awaited<ReturnType<typeof buildApp>>;
  audit: FakeAuditWriter;
  rows: SellerApplicationRow[];
  owners: Map<string, string>;
}> {
  const audit = new FakeAuditWriter();
  const rows: SellerApplicationRow[] = [];
  const owners = new Map<string, string>();

  const repository: SellerApplicationRepositoryPort = {
    createApplication(input) {
      const created = row({ ...input.application });
      rows.push(created);
      owners.set(input.actor.userId, created.id);
      return Promise.resolve({ status: 'created', row: created });
    },
    getOwnByUser(userId) {
      const id = owners.get(userId);
      return Promise.resolve(rows.find((candidate) => candidate.id === id));
    },
    updateApplication(id, expectedStatus, input) {
      const index = rows.findIndex(
        (candidate) => candidate.id === id && candidate.status === expectedStatus,
      );
      const current = rows[index];
      if (index === -1 || current === undefined) {
        return Promise.resolve({ status: 'lost' });
      }
      const updated: SellerApplicationRow = { ...current, ...input, updatedAt: new Date() };
      rows[index] = updated;
      return Promise.resolve({ status: 'updated', row: updated });
    },
    submitApplication(id, expectedStatus) {
      const index = rows.findIndex(
        (candidate) => candidate.id === id && candidate.status === expectedStatus,
      );
      const current = rows[index];
      if (index === -1 || current === undefined) {
        return Promise.resolve({ status: 'lost' });
      }
      const updated: SellerApplicationRow = {
        ...current,
        status: 'pending',
        updatedAt: new Date(),
      };
      rows[index] = updated;
      return Promise.resolve({ status: 'submitted', row: updated });
    },
  };
  const resolver = {
    getSellerAccountIdByUserAnyStatus: (userId: string) => Promise.resolve(owners.get(userId)),
  };
  const membership = {
    isApprovedMember: () => Promise.resolve(false),
    getSellerAccountIdByUser: () => Promise.resolve(undefined),
    getSellerAccountIdByUserAnyStatus: (userId: string) => Promise.resolve(owners.get(userId)),
  };
  const app = await buildApp(env, {
    sellerMembership: membership,
    sellerAccountResolver: membership,
    auditWriter: audit,
    sellerApplicationService: new SellerApplicationService(repository, resolver, audit),
  });
  return { app, audit, rows, owners };
}

const postApplication = (
  app: Awaited<ReturnType<typeof buildApp>>,
  payload: Record<string, unknown>,
  headers = buyer,
) => app.inject({ method: 'POST', url: '/v1/seller/application', headers, payload });

describe('seller application routes', () => {
  it('rejects anonymous callers before anything else', async () => {
    const { app } = await buildApplicationApp();

    for (const [method, url] of [
      ['GET', '/v1/seller/application'],
      ['POST', '/v1/seller/application'],
      ['PUT', '/v1/seller/application'],
      ['POST', '/v1/seller/application/submit'],
    ] as const) {
      const res = await app.inject({ method, url });
      expect(res.statusCode).toBe(401);
      expect(res.json()).toMatchObject({ code: 'UNAUTHORIZED' });
    }

    await app.close();
  });

  it('walks the full lifecycle: create, get, edit, submit, founder sees pending', async () => {
    const { app, audit, rows } = await buildApplicationApp();

    const created = await postApplication(app, applicationBody());
    expect(created.statusCode).toBe(201);
    expect(created.json()).toMatchObject({
      abn: '12345678901',
      legalName: 'Salty Sue Pty Ltd',
      displayName: 'Salty Sue',
      status: 'draft',
      cancelCutoffHours: 24,
      cancelPenaltyCents: 1000,
    });

    const got = await app.inject({ method: 'GET', url: '/v1/seller/application', headers: buyer });
    expect(got.statusCode).toBe(200);
    expect(got.json()).toMatchObject({ status: 'draft', boatName: 'The Herring' });

    const edited = await app.inject({
      method: 'PUT',
      url: '/v1/seller/application',
      headers: buyer,
      payload: applicationBody({ boatName: 'Wave Dancer' }),
    });
    expect(edited.statusCode).toBe(200);
    expect(edited.json()).toMatchObject({ boatName: 'Wave Dancer', status: 'draft' });

    const submitted = await app.inject({
      method: 'POST',
      url: '/v1/seller/application/submit',
      headers: buyer,
    });
    expect(submitted.statusCode).toBe(200);
    expect(submitted.json()).toMatchObject({ status: 'pending' });
    expect(rows[0]?.status).toBe('pending');

    const actions = audit.entries.filter((entry) => entry.action.startsWith('seller_application'));
    expect(actions.map((entry) => entry.action)).toEqual([
      'seller_application_created',
      'seller_application_updated',
      'seller_application_submitted',
    ]);
    expect(actions[0]).toMatchObject({
      actorId: 'fake_user_alice',
      role: 'buyer',
      entityType: 'seller_account',
      before: null,
    });
    expect(actions[2]).toMatchObject({
      before: { status: 'draft' },
      after: { status: 'pending' },
    });

    await app.close();
  });

  it('refuses a second application from the same user with the typed 409', async () => {
    const { app } = await buildApplicationApp();

    const first = await postApplication(app, applicationBody());
    expect(first.statusCode).toBe(201);

    const second = await postApplication(app, applicationBody({ abn: '99999999999' }));
    expect(second.statusCode).toBe(409);
    expect(second.json()).toMatchObject({ code: 'SELLER_ACCOUNT_EXISTS' });

    await app.close();
  });

  it('validates the body and rejects unknown keys (A-05)', async () => {
    const { app } = await buildApplicationApp();

    const badAbn = await postApplication(app, applicationBody({ abn: '123' }));
    expect(badAbn.statusCode).toBe(400);
    expect(badAbn.json()).toMatchObject({ code: 'VALIDATION_FAILED' });

    const unknownKey = await postApplication(app, applicationBody({ role: 'founder' }));
    expect(unknownKey.statusCode).toBe(400);
    expect(unknownKey.json()).toMatchObject({ code: 'VALIDATION_FAILED' });

    await app.close();
  });

  it('404s the get and submit when no application exists', async () => {
    const { app } = await buildApplicationApp();

    const got = await app.inject({ method: 'GET', url: '/v1/seller/application', headers: buyer });
    expect(got.statusCode).toBe(404);
    expect(got.json()).toMatchObject({ code: 'NOT_FOUND' });

    const submitted = await app.inject({
      method: 'POST',
      url: '/v1/seller/application/submit',
      headers: buyer,
    });
    expect(submitted.statusCode).toBe(404);
    expect(submitted.json()).toMatchObject({ code: 'NOT_FOUND' });

    await app.close();
  });

  it('refuses to submit a pending application and locks its edit', async () => {
    const { app } = await buildApplicationApp();

    await postApplication(app, applicationBody());
    await app.inject({ method: 'POST', url: '/v1/seller/application/submit', headers: buyer });

    const resubmit = await app.inject({
      method: 'POST',
      url: '/v1/seller/application/submit',
      headers: buyer,
    });
    expect(resubmit.statusCode).toBe(400);
    expect(resubmit.json()).toMatchObject({ code: 'INVALID_SELLER_STATUS_TRANSITION' });

    const edit = await app.inject({
      method: 'PUT',
      url: '/v1/seller/application',
      headers: buyer,
      payload: applicationBody({ port: 'Southport' }),
    });
    expect(edit.statusCode).toBe(409);
    expect(edit.json()).toMatchObject({ code: 'SELLER_APPLICATION_LOCKED' });

    await app.close();
  });

  it('lets a founder create their own application like any signed-in user', async () => {
    const { app } = await buildApplicationApp();

    const res = await postApplication(app, applicationBody(), founder);
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({ status: 'draft' });

    await app.close();
  });
});
