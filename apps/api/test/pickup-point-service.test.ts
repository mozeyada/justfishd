import { describe, expect, it } from 'vitest';

import { AppError } from '@justfishd/contracts';

import { FakeAuditWriter } from '../src/adapters/fake-audit-writer.js';
import type { AuditWriterPort } from '../src/ports/audit-writer.js';
import type {
  PickupPointRow,
  SellerPickupPointRow,
} from '../src/repositories/pickup-point-repository.js';
import {
  PickupPointService,
  type AdminActor,
  type PickupPointRepositoryPort,
  type SellerAccountResolverPort,
} from '../src/services/pickup-point-service.js';

const founder: AdminActor = { userId: 'fake_user_zee', email: 'zee@example.com', role: 'founder' };

const SELLER_ID = '11111111-1111-4111-8111-111111111111';
const OTHER_SELLER_ID = '22222222-2222-4222-8222-222222222222';
const POINT_ID = '33333333-3333-4333-8333-333333333333';

const samMembership: SellerAccountResolverPort = {
  getSellerAccountIdByUser: (userId) =>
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
  sellerDisplayNames: Map<string, string>;
}

function isBefore(point: PickupPointRow, after: { createdAt: Date; id: string }): boolean {
  return (
    point.createdAt.getTime() < after.createdAt.getTime() ||
    (point.createdAt.getTime() === after.createdAt.getTime() && point.id < after.id)
  );
}

function memoryRepo(
  points: PickupPointRow[] = [],
  links: SellerPickupPointRow[] = [],
): MemoryPointRepo {
  return {
    points,
    links,
    sellerDisplayNames: new Map([
      [SELLER_ID, 'Test Boats'],
      [OTHER_SELLER_ID, 'Other Boats'],
    ]),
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
      const rows = this.points
        .filter(
          (point) =>
            point.proposedBySellerAccountId === sellerAccountId || linkedPointIds.has(point.id),
        )
        .sort(
          (a, b) =>
            b.createdAt.getTime() - a.createdAt.getTime() ||
            (a.id < b.id ? 1 : a.id > b.id ? -1 : 0),
        );
      return Promise.resolve(rows);
    },
    listApprovedPoints() {
      const rows = this.points
        .filter((point) => point.status === 'approved')
        .sort((a, b) => a.name.localeCompare(b.name));
      return Promise.resolve(rows);
    },
    listPoints(options) {
      const filtered = this.points
        .filter((point) => options.status === undefined || point.status === options.status)
        .filter((point) => options.after === undefined || isBefore(point, options.after))
        .sort(
          (a, b) =>
            b.createdAt.getTime() - a.createdAt.getTime() ||
            (a.id < b.id ? 1 : a.id > b.id ? -1 : 0),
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
            displayName: this.sellerDisplayNames.get(link.sellerAccountId) ?? 'Unknown',
            permissionConfirmedAt: link.permissionConfirmedAt,
            confirmedBy: link.confirmedBy,
            evidenceNote: link.evidenceNote,
          })),
      );
    },
    sellerExists(id) {
      return Promise.resolve(this.sellerDisplayNames.has(id));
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

function service(
  repo: MemoryPointRepo,
  audit: AuditWriterPort = new FakeAuditWriter(),
): PickupPointService {
  return new PickupPointService(repo, audit, samMembership);
}

describe('PickupPointService seller flows', () => {
  it('proposes a point for the session seller account', async () => {
    const repo = memoryRepo();
    const result = await service(repo).propose('fake_user_sam', {
      name: 'Manly Boat Harbour',
      address: '1 Wyvernleigh Cl, Manly QLD 4179',
    });

    expect(result).toMatchObject({
      name: 'Manly Boat Harbour',
      status: 'proposed',
    });
    expect(repo.points).toHaveLength(1);
    expect(repo.points[0]?.proposedBySellerAccountId).toBe(SELLER_ID);
  });

  it('refuses to propose for a user without a seller account', async () => {
    await expect(
      service(memoryRepo()).propose('fake_buyer_alice', {
        name: 'Manly',
        address: '1 Wyvernleigh Cl',
      }),
    ).rejects.toSatisfy(
      (error: unknown) => error instanceof AppError && error.code === 'NOT_FOUND',
    );
  });

  it('lists own proposals and linked points together', async () => {
    const own = pointRow();
    const shared = pointRow({
      id: '88888888-8888-4888-8888-888888888888',
      name: 'Scarborough Marina',
      proposedBySellerAccountId: OTHER_SELLER_ID,
      status: 'approved',
      createdAt: new Date('2026-11-21T00:00:00.000Z'),
    });
    const unrelated = pointRow({
      id: '99999999-9999-4999-8999-999999999999',
      name: 'Mooloolaba Wharf',
      proposedBySellerAccountId: OTHER_SELLER_ID,
    });
    const repo = memoryRepo(
      [own, shared, unrelated],
      [
        linkRow({
          sellerAccountId: SELLER_ID,
          pickupPointId: shared.id,
          evidenceNote: 'shared berth',
        }),
      ],
    );

    const result = await service(repo).listOwn('fake_user_sam');

    expect(result.points.map((point) => point.id)).toEqual([shared.id, own.id]);
  });

  it('refuses to list for a user without a seller account', async () => {
    await expect(service(memoryRepo()).listOwn('fake_buyer_alice')).rejects.toSatisfy(
      (error: unknown) => error instanceof AppError && error.code === 'NOT_FOUND',
    );
  });

  it('exposes only approved points publicly', async () => {
    const approved = pointRow({ status: 'approved', name: 'Manly Boat Harbour' });
    const proposed = pointRow({ id: '99999999-9999-4999-8999-999999999999' });
    const inactive = pointRow({
      id: '88888888-8888-4888-8888-888888888888',
      status: 'inactive',
      name: 'Old Wharf',
    });
    const repo = memoryRepo([proposed, inactive, approved]);

    const result = await service(repo).listPublicPoints();

    expect(result.points).toEqual([
      { id: approved.id, name: 'Manly Boat Harbour', address: approved.address },
    ]);
  });
});

describe('PickupPointService admin flows', () => {
  it('lists points and paginates via the cursor', async () => {
    const older = pointRow({
      id: '99999999-9999-4999-8999-999999999999',
      createdAt: new Date('2026-11-19T00:00:00.000Z'),
    });
    const newer = pointRow({ createdAt: new Date('2026-11-21T00:00:00.000Z') });
    const repo = memoryRepo([newer, older]);

    const page = await service(repo).adminList({ limit: 1 });

    expect(page.points).toHaveLength(1);
    expect(page.points[0]).toMatchObject({
      id: newer.id,
      status: 'proposed',
      proposedBySellerAccountId: SELLER_ID,
    });
    expect(page.nextCursor).toBe('2026-11-21T00:00:00.000Z|33333333-3333-4333-8333-333333333333');

    const second = await service(repo).adminList({
      limit: 1,
      cursor: page.nextCursor ?? undefined,
    });
    expect(second.points[0]?.id).toBe(older.id);
    expect(second.nextCursor).toBeNull();
  });

  it('rejects an invalid cursor', async () => {
    await expect(
      service(memoryRepo([pointRow()])).adminList({ limit: 20, cursor: 'garbage' }),
    ).rejects.toSatisfy(
      (error: unknown) =>
        error instanceof AppError && error.code === 'VALIDATION_FAILED' && error.statusCode === 400,
    );
  });

  it('returns the detail with linked sellers, 404 for an unknown point', async () => {
    const repo = memoryRepo(
      [pointRow({ status: 'approved' })],
      [linkRow({ evidenceNote: 'shared berth agreement signed' })],
    );

    const detail = await service(repo).adminGet(POINT_ID);

    expect(detail).toMatchObject({
      id: POINT_ID,
      status: 'approved',
      linkedSellers: [
        {
          sellerAccountId: SELLER_ID,
          displayName: 'Test Boats',
          confirmedBy: 'fake_user_zee',
          evidenceNote: 'shared berth agreement signed',
        },
      ],
    });

    await expect(
      service(memoryRepo()).adminGet('99999999-9999-4999-8999-999999999999'),
    ).rejects.toSatisfy(
      (error: unknown) => error instanceof AppError && error.code === 'NOT_FOUND',
    );
  });

  it('approves a proposed point, records evidence and links the proposer', async () => {
    const repo = memoryRepo([pointRow()]);
    const audit = new FakeAuditWriter();

    const result = await service(repo, audit).approve(
      founder,
      POINT_ID,
      'marina manager email on file',
      'req-1',
      '127.0.0.1',
      '/v1/admin/pickup-points/:pickupPointId/approve',
    );

    expect(result).toMatchObject({
      id: POINT_ID,
      status: 'approved',
      permissionEvidence: 'marina manager email on file',
    });
    expect(repo.points[0]?.status).toBe('approved');
    expect(repo.links).toHaveLength(1);
    expect(repo.links[0]).toMatchObject({
      sellerAccountId: SELLER_ID,
      pickupPointId: POINT_ID,
      confirmedBy: 'fake_user_zee',
      evidenceNote: null,
    });
    expect(audit.entries).toHaveLength(1);
    expect(audit.entries[0]).toMatchObject({
      action: 'pickup_point_approved',
      entityType: 'pickup_point',
      entityId: POINT_ID,
      before: { status: 'proposed' },
      after: { status: 'approved' },
    });
  });

  it('refuses to approve a non-proposed point and audits the denial', async () => {
    const repo = memoryRepo([pointRow({ status: 'approved' })]);
    const audit = new FakeAuditWriter();

    await expect(
      service(repo, audit).approve(founder, POINT_ID, 'evidence', 'req-2', '127.0.0.1', '/t'),
    ).rejects.toSatisfy(
      (error: unknown) =>
        error instanceof AppError && error.code === 'INVALID_PICKUP_POINT_STATUS_TRANSITION',
    );

    expect(repo.points[0]?.status).toBe('approved');
    expect(repo.links).toHaveLength(0);
    expect(audit.entries[0]).toMatchObject({
      action: 'pickup_point_approved',
      before: { status: 'approved' },
      after: null,
    });
  });

  it('reports a lost concurrent approval', async () => {
    const repo = memoryRepo([pointRow()]);
    repo.approvePoint = () => Promise.resolve(undefined);
    const audit = new FakeAuditWriter();

    await expect(
      service(repo, audit).approve(founder, POINT_ID, 'evidence', 'req-3', '127.0.0.1', '/t'),
    ).rejects.toSatisfy(
      (error: unknown) =>
        error instanceof AppError &&
        error.code === 'INVALID_PICKUP_POINT_STATUS_TRANSITION' &&
        error.message.includes('concurrently'),
    );
    expect(audit.entries).toHaveLength(2);
    // The attempt entry claims the target status; the corrective entry
    // records the state that actually persisted (A-06).
    expect(audit.entries[0]).toMatchObject({
      action: 'pickup_point_approved',
      after: { status: 'approved' },
    });
    expect(audit.entries[1]).toMatchObject({
      action: 'pickup_point_approved',
      before: { status: 'proposed' },
      after: null,
    });
  });

  it('deactivates a proposed point (refusal) and an approved point (revoke)', async () => {
    const repo = memoryRepo([pointRow()]);
    const audit = new FakeAuditWriter();

    const refused = await service(repo, audit).deactivate(
      founder,
      POINT_ID,
      'no permission evidence supplied',
      'req-4',
      '127.0.0.1',
      '/t',
    );
    expect(refused.status).toBe('inactive');
    expect(audit.entries[0]).toMatchObject({
      action: 'pickup_point_deactivated',
      before: { status: 'proposed' },
      after: { status: 'inactive', reason: 'no permission evidence supplied' },
    });

    const repo2 = memoryRepo([pointRow({ status: 'approved' })]);
    const audit2 = new FakeAuditWriter();
    const revoked = await service(repo2, audit2).deactivate(
      founder,
      POINT_ID,
      undefined,
      'req-5',
      '127.0.0.1',
      '/t',
    );
    expect(revoked.status).toBe('inactive');
    expect(audit2.entries[0]).toMatchObject({
      action: 'pickup_point_deactivated',
      before: { status: 'approved' },
      after: { status: 'inactive' },
    });
  });

  it('refuses to deactivate an inactive point', async () => {
    const repo = memoryRepo([pointRow({ status: 'inactive' })]);

    await expect(
      service(repo).deactivate(founder, POINT_ID, undefined, 'req-6', '127.0.0.1', '/t'),
    ).rejects.toSatisfy(
      (error: unknown) =>
        error instanceof AppError && error.code === 'INVALID_PICKUP_POINT_STATUS_TRANSITION',
    );
    expect(repo.points[0]?.status).toBe('inactive');
  });

  it('links a second seller to an approved point and audits it', async () => {
    const repo = memoryRepo([pointRow({ status: 'approved' })], [linkRow()]);
    const audit = new FakeAuditWriter();

    const detail = await service(repo, audit).link(
      founder,
      POINT_ID,
      OTHER_SELLER_ID,
      'shared berth agreement signed',
      'req-7',
      '127.0.0.1',
      '/v1/admin/pickup-points/:pickupPointId/link',
    );

    expect(detail.linkedSellers.map((link) => link.sellerAccountId)).toEqual([
      SELLER_ID,
      OTHER_SELLER_ID,
    ]);
    expect(audit.entries[0]).toMatchObject({
      action: 'pickup_point_linked',
      entityType: 'pickup_point',
      entityId: POINT_ID,
      before: null,
      after: { sellerAccountId: OTHER_SELLER_ID, evidenceNote: 'shared berth agreement signed' },
    });
  });

  it('refuses to link to a point that is not approved', async () => {
    const repo = memoryRepo([pointRow()]);
    const audit = new FakeAuditWriter();

    await expect(
      service(repo, audit).link(
        founder,
        POINT_ID,
        OTHER_SELLER_ID,
        'note',
        'req-8',
        '127.0.0.1',
        '/t',
      ),
    ).rejects.toSatisfy(
      (error: unknown) =>
        error instanceof AppError && error.code === 'INVALID_PICKUP_POINT_STATUS_TRANSITION',
    );
    expect(repo.links).toHaveLength(0);
    expect(audit.entries[0]).toMatchObject({ action: 'pickup_point_linked', after: null });
  });

  it('reports an unknown link target as NOT_FOUND without auditing (A-06)', async () => {
    const repo = memoryRepo([pointRow({ status: 'approved' })]);
    const audit = new FakeAuditWriter();

    await expect(
      service(repo, audit).link(
        founder,
        POINT_ID,
        '99999999-9999-4999-8999-999999999999',
        'note',
        'req-9',
        '127.0.0.1',
        '/t',
      ),
    ).rejects.toSatisfy(
      (error: unknown) => error instanceof AppError && error.code === 'NOT_FOUND',
    );
    expect(repo.links).toHaveLength(0);
    expect(audit.entries).toHaveLength(0);
  });

  it('reports a duplicate link as a conflict and corrects the optimistic entry (A-06)', async () => {
    const repo = memoryRepo([pointRow({ status: 'approved' })], [linkRow()]);
    const audit = new FakeAuditWriter();

    await expect(
      service(repo, audit).link(founder, POINT_ID, SELLER_ID, 'again', 'req-10', '127.0.0.1', '/t'),
    ).rejects.toSatisfy(
      (error: unknown) =>
        error instanceof AppError &&
        error.code === 'PICKUP_POINT_LINK_EXISTS' &&
        error.statusCode === 409,
    );
    expect(audit.entries).toHaveLength(2);
    expect(audit.entries[0]).toMatchObject({
      action: 'pickup_point_linked',
      after: { sellerAccountId: SELLER_ID, evidenceNote: 'again' },
    });
    expect(audit.entries[1]).toMatchObject({
      action: 'pickup_point_linked',
      before: { status: 'approved' },
      after: null,
    });
  });

  it('fails closed: an audit-write failure aborts the approval before any change', async () => {
    const repo = memoryRepo([pointRow()]);
    const failingAudit: AuditWriterPort = {
      write: () => Promise.reject(new Error('audit store down')),
    };

    await expect(
      service(repo, failingAudit).approve(
        founder,
        POINT_ID,
        'evidence',
        'req-11',
        '127.0.0.1',
        '/t',
      ),
    ).rejects.toThrow('audit store down');

    expect(repo.points[0]?.status).toBe('proposed');
    expect(repo.links).toHaveLength(0);
  });
});
