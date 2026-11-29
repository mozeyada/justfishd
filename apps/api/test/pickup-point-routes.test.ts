import { describe, expect, it } from 'vitest';

import { FakeAuditWriter } from '../src/adapters/fake-audit-writer.js';
import { buildApp } from '../src/app.js';
import type { BuildAppOptions } from '../src/app.js';
import type { Env } from '../src/env.js';
import type {
  PickupPointRow,
  SellerPickupPointRow,
} from '../src/repositories/pickup-point-repository.js';
import { PickupPointService } from '../src/services/pickup-point-service.js';
import type { PickupPointRepositoryPort } from '../src/services/pickup-point-service.js';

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

const SELLER_ID = '11111111-1111-4111-8111-111111111111';
const OTHER_SELLER_ID = '22222222-2222-4222-8222-222222222222';
const POINT_ID = '33333333-3333-4333-8333-333333333333';

const samMembership = {
  isApprovedMember: (userId: string) => Promise.resolve(userId === 'fake_user_sam'),
  getSellerAccountIdByUser: (userId: string) =>
    Promise.resolve(userId === 'fake_user_sam' ? SELLER_ID : undefined),
};

function pointRow(overrides: Partial<PickupPointRow> = {}): PickupPointRow {
  return {
    id: POINT_ID,
    name: 'Manly Boat Harbour',
    address: '1 Wyvernleigh Cl, Manly QLD 4179',
    status: 'proposed',
    proposedBySellerAccountId: SELLER_ID,
    permissionEvidence: null,
    createdAt: new Date('2026-11-20T00:00:00.000Z'),
    updatedAt: new Date('2026-11-20T00:00:00.000Z'),
    ...overrides,
  };
}

function linkRow(overrides: Partial<SellerPickupPointRow> = {}): SellerPickupPointRow {
  return {
    id: '44444444-4444-4444-8444-444444444444',
    sellerAccountId: SELLER_ID,
    pickupPointId: POINT_ID,
    permissionConfirmedAt: new Date('2026-11-21T00:00:00.000Z'),
    confirmedBy: 'fake_user_zee',
    evidenceNote: null,
    createdAt: new Date('2026-11-21T00:00:00.000Z'),
    updatedAt: new Date('2026-11-21T00:00:00.000Z'),
    ...overrides,
  };
}

interface MemoryPointRepo extends PickupPointRepositoryPort {
  points: PickupPointRow[];
  links: SellerPickupPointRow[];
}

function stubRepository(
  points: PickupPointRow[] = [],
  links: SellerPickupPointRow[] = [],
): MemoryPointRepo {
  return {
    points,
    links,
    createProposal({ sellerAccountId, name, address }) {
      const row: PickupPointRow = {
        id: `55555555-5555-4555-8555-${String(this.points.length).padStart(12, '0')}`,
        name,
        address,
        status: 'proposed',
        proposedBySellerAccountId: sellerAccountId,
        permissionEvidence: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      this.points.push(row);
      return Promise.resolve(row);
    },
    listBySeller(sellerAccountId) {
      const linkedPointIds = new Set(
        this.links
          .filter((link) => link.sellerAccountId === sellerAccountId)
          .map((link) => link.pickupPointId),
      );
      return Promise.resolve(
        this.points.filter(
          (point) =>
            point.proposedBySellerAccountId === sellerAccountId || linkedPointIds.has(point.id),
        ),
      );
    },
    listApprovedPoints() {
      return Promise.resolve(this.points.filter((point) => point.status === 'approved'));
    },
    listPoints(options) {
      const filtered = this.points.filter(
        (point) => options.status === undefined || point.status === options.status,
      );
      return Promise.resolve({
        points: filtered.slice(0, options.limit),
        hasMore: filtered.length > options.limit,
      });
    },
    getPoint(id) {
      return Promise.resolve(this.points.find((point) => point.id === id));
    },
    listLinkedSellers(pickupPointId) {
      return Promise.resolve(
        this.links
          .filter((link) => link.pickupPointId === pickupPointId)
          .map((link) => ({
            sellerAccountId: link.sellerAccountId,
            displayName: link.sellerAccountId === SELLER_ID ? 'Test Boats' : 'Other Boats',
            permissionConfirmedAt: link.permissionConfirmedAt,
            confirmedBy: link.confirmedBy,
            evidenceNote: link.evidenceNote,
          })),
      );
    },
    sellerExists(id) {
      return Promise.resolve(id === SELLER_ID || id === OTHER_SELLER_ID);
    },
    transitionStatus(id, from, to) {
      const index = this.points.findIndex((point) => point.id === id && point.status === from);
      if (index === -1) {
        return Promise.resolve(undefined);
      }
      const current = this.points[index];
      if (current === undefined) {
        return Promise.resolve(undefined);
      }
      const updated: PickupPointRow = { ...current, status: to };
      this.points = this.points.map((point) => (point.id === id ? updated : point));
      return Promise.resolve(updated);
    },
    approvePoint({ id, evidence, confirmedBy }) {
      const index = this.points.findIndex(
        (point) => point.id === id && point.status === 'proposed',
      );
      if (index === -1) {
        return Promise.resolve(undefined);
      }
      const current = this.points[index];
      if (current === undefined) {
        return Promise.resolve(undefined);
      }
      const point: PickupPointRow = {
        ...current,
        status: 'approved',
        permissionEvidence: evidence,
      };
      this.points = this.points.map((candidate) => (candidate.id === id ? point : candidate));
      const link: SellerPickupPointRow = linkRow({
        id: `66666666-6666-4666-8666-${String(this.links.length).padStart(12, '0')}`,
        sellerAccountId: point.proposedBySellerAccountId,
        pickupPointId: point.id,
        permissionConfirmedAt: new Date(),
        confirmedBy,
        evidenceNote: null,
      });
      this.links.push(link);
      return Promise.resolve({ point, link });
    },
    createLink({ sellerAccountId, pickupPointId, confirmedBy, evidenceNote }) {
      if (
        this.links.some(
          (link) =>
            link.sellerAccountId === sellerAccountId && link.pickupPointId === pickupPointId,
        )
      ) {
        return Promise.resolve({ status: 'duplicate' });
      }
      const link: SellerPickupPointRow = linkRow({
        id: `77777777-7777-4777-8777-${String(this.links.length).padStart(12, '0')}`,
        sellerAccountId,
        pickupPointId,
        permissionConfirmedAt: new Date(),
        confirmedBy,
        evidenceNote,
      });
      this.links.push(link);
      return Promise.resolve({ status: 'created', link });
    },
  };
}

async function buildPointsApp(
  repository: MemoryPointRepo = stubRepository(),
  options: BuildAppOptions = {},
): Promise<{ app: Awaited<ReturnType<typeof buildApp>>; audit: FakeAuditWriter }> {
  const audit = new FakeAuditWriter();
  const app = await buildApp(env, {
    sellerMembership: samMembership,
    auditWriter: audit,
    pickupPointService: new PickupPointService(repository, audit, samMembership),
    ...options,
  });
  return { app, audit };
}

describe('public pickup point catalogue', () => {
  it('serves approved points without a token', async () => {
    const { app } = await buildPointsApp(
      stubRepository([
        pointRow({ status: 'approved' }),
        pointRow({ id: '99999999-9999-4999-8999-999999999999' }),
      ]),
    );

    const res = await app.inject({ method: 'GET', url: '/v1/pickup-points' });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      points: [{ id: POINT_ID, name: 'Manly Boat Harbour', address: pointRow().address }],
    });

    await app.close();
  });
});

describe('seller pickup point routes', () => {
  it('lets an approved seller propose a point, denies buyers and anonymous callers', async () => {
    const { app } = await buildPointsApp();

    const res = await app.inject({
      method: 'POST',
      url: '/v1/seller/pickup-points',
      headers: seller,
      payload: { name: 'Manly Boat Harbour', address: '1 Wyvernleigh Cl, Manly QLD 4179' },
    });
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({ name: 'Manly Boat Harbour', status: 'proposed' });

    const buyerAttempt = await app.inject({
      method: 'POST',
      url: '/v1/seller/pickup-points',
      headers: buyer,
      payload: { name: 'Manly', address: '1 Wyvernleigh Cl' },
    });
    expect(buyerAttempt.statusCode).toBe(403);
    expect(buyerAttempt.json()).toMatchObject({ code: 'FORBIDDEN' });

    const anonymous = await app.inject({
      method: 'POST',
      url: '/v1/seller/pickup-points',
      payload: { name: 'Manly', address: '1 Wyvernleigh Cl' },
    });
    expect(anonymous.statusCode).toBe(401);

    await app.close();
  });

  it('validates the proposal body', async () => {
    const { app } = await buildPointsApp();

    const res = await app.inject({
      method: 'POST',
      url: '/v1/seller/pickup-points',
      headers: seller,
      payload: { name: '', address: '1 Wyvernleigh Cl' },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ code: 'VALIDATION_FAILED' });

    await app.close();
  });

  it('lists the seller own points', async () => {
    const { app } = await buildPointsApp(stubRepository([pointRow()]));

    const res = await app.inject({
      method: 'GET',
      url: '/v1/seller/pickup-points',
      headers: seller,
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      points: [{ id: POINT_ID, name: 'Manly Boat Harbour', status: 'proposed' }],
    });

    await app.close();
  });
});

describe('admin pickup point routes', () => {
  it('denies buyers and sellers the founder-only routes', async () => {
    const { app } = await buildPointsApp();

    for (const headers of [buyer, seller]) {
      const list = await app.inject({ method: 'GET', url: '/v1/admin/pickup-points', headers });
      expect(list.statusCode).toBe(403);
      expect(list.json()).toMatchObject({ code: 'FORBIDDEN' });

      const approve = await app.inject({
        method: 'POST',
        url: `/v1/admin/pickup-points/${POINT_ID}/approve`,
        headers,
        payload: { permissionEvidence: 'email on file' },
      });
      expect(approve.statusCode).toBe(403);
    }

    await app.close();
  });

  it('lists and filters points for a founder', async () => {
    const { app } = await buildPointsApp(
      stubRepository([
        pointRow({ status: 'approved' }),
        pointRow({ id: '99999999-9999-4999-8999-999999999999' }),
      ]),
    );

    const all = await app.inject({
      method: 'GET',
      url: '/v1/admin/pickup-points',
      headers: founder,
    });
    expect(all.statusCode).toBe(200);
    expect(all.json()).toMatchObject({
      points: [
        { id: POINT_ID, status: 'approved' },
        { id: '99999999-9999-4999-8999-999999999999', status: 'proposed' },
      ],
      nextCursor: null,
    });

    const proposed = await app.inject({
      method: 'GET',
      url: '/v1/admin/pickup-points?status=proposed',
      headers: founder,
    });
    expect(proposed.statusCode).toBe(200);
    expect(proposed.json()).toMatchObject({
      points: [
        {
          id: '99999999-9999-4999-8999-999999999999',
          status: 'proposed',
          proposedBySellerAccountId: SELLER_ID,
        },
      ],
      nextCursor: null,
    });

    await app.close();
  });

  it('approves a proposed point with evidence and audits the action', async () => {
    const { app, audit } = await buildPointsApp(stubRepository([pointRow()]));

    const res = await app.inject({
      method: 'POST',
      url: `/v1/admin/pickup-points/${POINT_ID}/approve`,
      headers: founder,
      payload: { permissionEvidence: 'marina manager email on file' },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      id: POINT_ID,
      status: 'approved',
      permissionEvidence: 'marina manager email on file',
    });

    const actions = audit.entries.filter((entry) => entry.action.startsWith('pickup_point_'));
    expect(actions).toHaveLength(1);
    expect(actions[0]).toMatchObject({
      action: 'pickup_point_approved',
      entityType: 'pickup_point',
      entityId: POINT_ID,
      before: { status: 'proposed' },
      after: { status: 'approved' },
    });

    await app.close();
  });

  it('refuses a second approval with the typed error', async () => {
    const { app } = await buildPointsApp(stubRepository([pointRow({ status: 'approved' })]));

    const res = await app.inject({
      method: 'POST',
      url: `/v1/admin/pickup-points/${POINT_ID}/approve`,
      headers: founder,
      payload: { permissionEvidence: 'again' },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ code: 'INVALID_PICKUP_POINT_STATUS_TRANSITION' });

    await app.close();
  });

  it('links a second seller to an approved point and reports duplicates as 409', async () => {
    const { app } = await buildPointsApp(
      stubRepository([pointRow({ status: 'approved' })], [linkRow()]),
    );

    const link = await app.inject({
      method: 'POST',
      url: `/v1/admin/pickup-points/${POINT_ID}/link`,
      headers: founder,
      payload: { sellerAccountId: OTHER_SELLER_ID, evidenceNote: 'shared berth agreement signed' },
    });
    expect(link.statusCode).toBe(200);
    expect(link.json()).toMatchObject({
      id: POINT_ID,
      linkedSellers: [
        { sellerAccountId: SELLER_ID, displayName: 'Test Boats' },
        {
          sellerAccountId: OTHER_SELLER_ID,
          displayName: 'Other Boats',
          evidenceNote: 'shared berth agreement signed',
        },
      ],
    });

    const duplicate = await app.inject({
      method: 'POST',
      url: `/v1/admin/pickup-points/${POINT_ID}/link`,
      headers: founder,
      payload: { sellerAccountId: OTHER_SELLER_ID, evidenceNote: 'again' },
    });
    expect(duplicate.statusCode).toBe(409);
    expect(duplicate.json()).toMatchObject({ code: 'PICKUP_POINT_LINK_EXISTS' });

    await app.close();
  });

  it('deactivates an approved point and reports unknown points as 404', async () => {
    const { app, audit } = await buildPointsApp(
      stubRepository([pointRow({ status: 'approved' })], [linkRow()]),
    );

    const res = await app.inject({
      method: 'POST',
      url: `/v1/admin/pickup-points/${POINT_ID}/deactivate`,
      headers: founder,
      payload: { reason: 'lease ended' },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ id: POINT_ID, status: 'inactive' });

    expect(
      audit.entries.filter((entry) => entry.action === 'pickup_point_deactivated')[0],
    ).toMatchObject({
      before: { status: 'approved' },
      after: { status: 'inactive', reason: 'lease ended' },
    });

    const missing = await app.inject({
      method: 'POST',
      url: '/v1/admin/pickup-points/99999999-9999-4999-8999-999999999999/deactivate',
      headers: founder,
    });
    expect(missing.statusCode).toBe(404);
    expect(missing.json()).toMatchObject({ code: 'NOT_FOUND' });

    await app.close();
  });

  it('rejects malformed point ids and approve bodies', async () => {
    const { app } = await buildPointsApp();

    const badId = await app.inject({
      method: 'GET',
      url: '/v1/admin/pickup-points/not-a-uuid',
      headers: founder,
    });
    expect(badId.statusCode).toBe(400);
    expect(badId.json()).toMatchObject({ code: 'VALIDATION_FAILED' });

    const missingEvidence = await app.inject({
      method: 'POST',
      url: `/v1/admin/pickup-points/${POINT_ID}/approve`,
      headers: founder,
      payload: {},
    });
    expect(missingEvidence.statusCode).toBe(400);
    expect(missingEvidence.json()).toMatchObject({ code: 'VALIDATION_FAILED' });

    await app.close();
  });
});
