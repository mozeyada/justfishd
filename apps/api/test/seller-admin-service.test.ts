import { describe, expect, it } from 'vitest';

import { AppError } from '@justfishd/contracts';

import { FakeAuditWriter } from '../src/adapters/fake-audit-writer.js';
import { FakeStorageProvider } from '../src/adapters/fake-storage-provider.js';
import type { AuditWriterPort } from '../src/ports/audit-writer.js';
import type { StorageProviderPort } from '../src/ports/storage-provider.js';
import type {
  SellerAccountRow,
  SellerDocumentRow,
} from '../src/repositories/seller-admin-repository.js';
import {
  SellerAdminService,
  type AdminActor,
  type SellerAdminRepositoryPort,
} from '../src/services/seller-admin-service.js';

const founder: AdminActor = { userId: 'fake_user_zee', email: 'zee@example.com', role: 'founder' };

const SELLER_ID = '11111111-1111-4111-8111-111111111111';

function sellerRow(overrides: Partial<SellerAccountRow> = {}): SellerAccountRow {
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
    ...overrides,
  };
}

function documentRow(overrides: Partial<SellerDocumentRow> = {}): SellerDocumentRow {
  return {
    id: '22222222-2222-4222-8222-222222222222',
    sellerAccountId: SELLER_ID,
    vesselId: null,
    kind: 'fishing_authority',
    storageKey: 'docs/test.pdf',
    mime: 'application/pdf',
    sizeBytes: 1024,
    checksum: 'abc',
    validUntil: new Date('2027-01-01T00:00:00.000Z'),
    uploadedBy: 'fake_user_sam',
    createdAt: new Date('2026-11-20T00:00:00.000Z'),
    updatedAt: new Date('2026-11-20T00:00:00.000Z'),
    ...overrides,
  };
}

function isBefore(seller: SellerAccountRow, after: { createdAt: Date; id: string }): boolean {
  return (
    seller.createdAt.getTime() < after.createdAt.getTime() ||
    (seller.createdAt.getTime() === after.createdAt.getTime() && seller.id < after.id)
  );
}

interface MemorySellerRepo extends SellerAdminRepositoryPort {
  sellers: SellerAccountRow[];
  documents: SellerDocumentRow[];
  transitionCalls: Array<{ id: string; from: string; to: string; approvedBy: string | undefined }>;
}

function memoryRepo(
  sellers: SellerAccountRow[] = [],
  documents: SellerDocumentRow[] = [],
): MemorySellerRepo {
  return {
    sellers,
    documents,
    transitionCalls: [],
    listSellers(options) {
      const filtered = this.sellers
        .filter((seller) => options.status === undefined || seller.status === options.status)
        .filter((seller) => options.after === undefined || isBefore(seller, options.after));
      return Promise.resolve({
        sellers: filtered.slice(0, options.limit),
        hasMore: filtered.length > options.limit,
      });
    },
    getSeller(id) {
      return Promise.resolve(this.sellers.find((seller) => seller.id === id));
    },
    listDocuments(sellerAccountId) {
      return Promise.resolve(
        this.documents.filter((document) => document.sellerAccountId === sellerAccountId),
      );
    },
    getDocument(sellerAccountId, documentId) {
      return Promise.resolve(
        this.documents.find(
          (document) => document.sellerAccountId === sellerAccountId && document.id === documentId,
        ),
      );
    },
    transitionStatus(id, from, to, approvedBy) {
      this.transitionCalls.push({ id, from, to, approvedBy });
      const index = this.sellers.findIndex((seller) => seller.id === id && seller.status === from);
      if (index === -1) {
        return Promise.resolve(undefined);
      }
      const current = this.sellers[index];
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
      this.sellers = this.sellers.map((seller) => (seller.id === id ? updated : seller));
      return Promise.resolve(updated);
    },
    updateCancellationPolicy(id, expected, next) {
      const index = this.sellers.findIndex(
        (seller) =>
          seller.id === id &&
          seller.cancelCutoffHours === expected.cancelCutoffHours &&
          seller.cancelPenaltyCents === expected.cancelPenaltyCents,
      );
      const current = index === -1 ? undefined : this.sellers[index];
      if (current === undefined) {
        return Promise.resolve(undefined);
      }
      const updated: SellerAccountRow = { ...current, ...next };
      this.sellers = this.sellers.map((seller) => (seller.id === id ? updated : seller));
      return Promise.resolve(updated);
    },
  };
}

function firstSeller(repo: MemorySellerRepo): SellerAccountRow {
  const seller = repo.sellers[0];
  if (seller === undefined) {
    throw new Error('test fixture missing seller row');
  }
  return seller;
}

const storage = new FakeStorageProvider();

function makeService(
  repository: MemorySellerRepo,
  audit: AuditWriterPort = new FakeAuditWriter(),
): SellerAdminService {
  return new SellerAdminService(repository, audit, storage);
}

function nonSigningStorage(): StorageProviderPort {
  return {
    putObject: () => Promise.resolve(),
    delete: () => Promise.resolve(),
    signedGetUrl: () => Promise.reject(new Error('signedGetUrl must not be called')),
    headObject: () => Promise.reject(new Error('headObject must not be called')),
  };
}

describe('SellerAdminService.listSellers', () => {
  it('maps rows to summaries and paginates via the cursor', async () => {
    const older = sellerRow({
      id: '33333333-3333-4333-8333-333333333333',
      createdAt: new Date('2026-11-19T00:00:00.000Z'),
    });
    const newer = sellerRow({ createdAt: new Date('2026-11-21T00:00:00.000Z') });
    const service = makeService(memoryRepo([newer, older]));

    const page = await service.listSellers({ limit: 1 });

    expect(page.sellers).toHaveLength(1);
    expect(page.sellers[0]).toMatchObject({
      id: newer.id,
      status: 'pending',
      cancelCutoffHours: 24,
      cancelPenaltyCents: 1000,
      createdAt: '2026-11-21T00:00:00.000Z',
    });
    expect(page.nextCursor).toBe('2026-11-21T00:00:00.000Z|11111111-1111-4111-8111-111111111111');

    const second = await service.listSellers({ limit: 1, cursor: page.nextCursor ?? undefined });
    expect(second.sellers[0]?.id).toBe(older.id);
    expect(second.nextCursor).toBeNull();
  });

  it('rejects an invalid cursor', async () => {
    const service = makeService(memoryRepo([sellerRow()]));

    await expect(service.listSellers({ limit: 20, cursor: 'garbage' })).rejects.toSatisfy(
      (error: unknown) =>
        error instanceof AppError && error.code === 'VALIDATION_FAILED' && error.statusCode === 400,
    );
  });
});

describe('SellerAdminService.getSeller', () => {
  it('throws NOT_FOUND for an unknown seller', async () => {
    const service = makeService(memoryRepo());

    await expect(service.getSeller('44444444-4444-4444-8444-444444444444')).rejects.toSatisfy(
      (error: unknown) => error instanceof AppError && error.code === 'NOT_FOUND',
    );
  });

  it('maps the detail and computes document expiry', async () => {
    const seller = sellerRow({
      approvedAt: new Date('2026-11-22T00:00:00.000Z'),
      approvedBy: 'fake_user_zee',
    });
    const valid = documentRow({ kind: 'fisher_licence' });
    const expired = documentRow({
      id: '66666666-6666-4666-8666-666666666666',
      validUntil: new Date('2020-01-01T00:00:00.000Z'),
      kind: 'safe_food_accreditation',
    });
    const service = makeService(memoryRepo([seller], [valid, expired]));

    const detail = await service.getSeller(seller.id);

    expect(detail).toMatchObject({
      id: seller.id,
      approvedAt: '2026-11-22T00:00:00.000Z',
      approvedBy: 'fake_user_zee',
      documents: [
        { kind: 'fisher_licence', expired: false },
        { kind: 'safe_food_accreditation', expired: true },
      ],
    });
  });
});

describe('SellerAdminService transitions', () => {
  it('approves a pending seller, sets approver fields, and audits the change', async () => {
    const repo = memoryRepo([sellerRow({ status: 'pending' })]);
    const audit = new FakeAuditWriter();
    const service = makeService(repo, audit);
    const sellerId = firstSeller(repo).id;

    const result = await service.approve(
      founder,
      sellerId,
      'req-1',
      '127.0.0.1',
      '/v1/admin/sellers/:sellerId/approve',
    );

    expect(result.status).toBe('approved');
    const updated = firstSeller(repo);
    expect(updated.status).toBe('approved');
    expect(updated.approvedBy).toBe('fake_user_zee');
    expect(updated.approvedAt).toBeInstanceOf(Date);
    expect(audit.entries).toHaveLength(1);
    expect(audit.entries[0]).toMatchObject({
      actorId: 'fake_user_zee',
      role: 'founder',
      action: 'seller_approved',
      entityType: 'seller_account',
      entityId: sellerId,
      before: { status: 'pending' },
      after: { status: 'approved' },
      requestId: 'req-1',
      target: '/v1/admin/sellers/:sellerId/approve',
      ip: '127.0.0.1',
    });
  });

  it('rejects a pending seller with the reason in the audit entry', async () => {
    const repo = memoryRepo([sellerRow({ status: 'pending' })]);
    const audit = new FakeAuditWriter();
    const service = makeService(repo, audit);
    const sellerId = firstSeller(repo).id;

    const result = await service.reject(
      founder,
      sellerId,
      'licence unreadable',
      'req-2',
      '127.0.0.1',
      '/v1/admin/sellers/:sellerId/reject',
    );

    expect(result.status).toBe('rejected');
    expect(audit.entries[0]).toMatchObject({
      action: 'seller_rejected',
      before: { status: 'pending' },
      after: { status: 'rejected', reason: 'licence unreadable' },
    });
  });

  it('pauses an approved seller and resumes a paused one', async () => {
    const repo = memoryRepo([sellerRow({ status: 'approved' })]);
    const audit = new FakeAuditWriter();
    const service = makeService(repo, audit);
    const sellerId = firstSeller(repo).id;

    const paused = await service.pause(
      founder,
      sellerId,
      'boat in dry dock',
      'req-3',
      '127.0.0.1',
      '/v1/admin/sellers/:sellerId/pause',
    );
    expect(paused.status).toBe('paused');
    expect(audit.entries[0]).toMatchObject({
      action: 'seller_paused',
      after: { status: 'paused', reason: 'boat in dry dock' },
    });

    const resumed = await service.resume(
      founder,
      sellerId,
      'req-4',
      '127.0.0.1',
      '/v1/admin/sellers/:sellerId/resume',
    );
    expect(resumed.status).toBe('approved');
    expect(audit.entries[1]).toMatchObject({
      action: 'seller_resumed',
      before: { status: 'paused' },
      after: { status: 'approved' },
    });
  });

  it.each([
    ['approve', 'draft', 'seller_approved'],
    ['reject', 'approved', 'seller_rejected'],
    ['pause', 'pending', 'seller_paused'],
    ['resume', 'rejected', 'seller_resumed'],
  ] as const)('%s of a %s seller is refused and audited as denied', async (kind, from, action) => {
    const repo = memoryRepo([sellerRow({ status: from })]);
    const audit = new FakeAuditWriter();
    const service = makeService(repo, audit);
    const sellerId = firstSeller(repo).id;
    const target = `/v1/admin/sellers/:sellerId/${kind}`;

    const attempt =
      kind === 'reject'
        ? service.reject(founder, sellerId, 'reason', 'req-5', '127.0.0.1', target)
        : kind === 'pause'
          ? service.pause(founder, sellerId, 'reason', 'req-5', '127.0.0.1', target)
          : kind === 'approve'
            ? service.approve(founder, sellerId, 'req-5', '127.0.0.1', target)
            : service.resume(founder, sellerId, 'req-5', '127.0.0.1', target);

    await expect(attempt).rejects.toSatisfy(
      (error: unknown) =>
        error instanceof AppError && error.code === 'INVALID_SELLER_STATUS_TRANSITION',
    );

    expect(firstSeller(repo).status).toBe(from);
    expect(audit.entries).toHaveLength(1);
    expect(audit.entries[0]).toMatchObject({
      action,
      before: { status: from },
      after: null,
    });
  });

  it('refuses a lost concurrent update and reports the conflict', async () => {
    const repo = memoryRepo([sellerRow({ status: 'pending' })]);
    const audit = new FakeAuditWriter();
    const service = makeService(repo, audit);
    const sellerId = firstSeller(repo).id;
    // Another writer flips the status between the service's read and update:
    // the conditional update then matches zero rows.
    repo.transitionStatus = () => Promise.resolve(undefined);

    await expect(
      service.approve(
        founder,
        sellerId,
        'req-6',
        '127.0.0.1',
        '/v1/admin/sellers/:sellerId/approve',
      ),
    ).rejects.toSatisfy(
      (error: unknown) =>
        error instanceof AppError &&
        error.code === 'INVALID_SELLER_STATUS_TRANSITION' &&
        error.message.includes('concurrently'),
    );
    expect(audit.entries).toHaveLength(2);
    // The attempt entry claims the target status; the corrective entry
    // records the state that actually persisted (A-06).
    expect(audit.entries[0]).toMatchObject({
      action: 'seller_approved',
      after: { status: 'approved' },
    });
    expect(audit.entries[1]).toMatchObject({
      action: 'seller_approved',
      before: { status: 'pending' },
      after: null,
    });
  });

  it('does not audit a transition for an unknown seller', async () => {
    const audit = new FakeAuditWriter();
    const service = makeService(memoryRepo(), audit);

    await expect(
      service.approve(
        founder,
        '55555555-5555-4555-8555-555555555555',
        'req-7',
        '127.0.0.1',
        '/v1/admin/sellers/:sellerId/approve',
      ),
    ).rejects.toSatisfy(
      (error: unknown) => error instanceof AppError && error.code === 'NOT_FOUND',
    );

    expect(audit.entries).toHaveLength(0);
  });

  it('fails closed: an audit-write failure aborts before any status change', async () => {
    const repo = memoryRepo([sellerRow({ status: 'pending' })]);
    const failingAudit: AuditWriterPort = {
      write: () => Promise.reject(new Error('audit store down')),
    };
    const service = makeService(repo, failingAudit);
    const sellerId = firstSeller(repo).id;

    await expect(
      service.approve(
        founder,
        sellerId,
        'req-8',
        '127.0.0.1',
        '/v1/admin/sellers/:sellerId/approve',
      ),
    ).rejects.toThrow('audit store down');

    expect(repo.transitionCalls).toHaveLength(0);
    expect(firstSeller(repo).status).toBe('pending');
  });
});

describe('SellerAdminService.updateCancellationPolicy', () => {
  const TARGET = '/v1/admin/sellers/:sellerId/cancellation-policy';
  const NEXT = { cancelCutoffHours: 48, cancelPenaltyCents: 2500 };
  const CURRENT = { cancelCutoffHours: 24, cancelPenaltyCents: 1000 };

  function call(service: SellerAdminService, sellerId = SELLER_ID, requestId = 'req-12') {
    return service.updateCancellationPolicy(
      founder,
      sellerId,
      NEXT,
      requestId,
      '127.0.0.1',
      TARGET,
    );
  }

  it('updates the policy and audits before/after (F-1)', async () => {
    const repo = memoryRepo([sellerRow({ status: 'approved' })]);
    const audit = new FakeAuditWriter();
    const result = await call(makeService(repo, audit));

    expect(result).toMatchObject(NEXT);
    expect(firstSeller(repo)).toMatchObject({ ...NEXT, cancelPenaltyCents: 2500n });
    expect(audit.entries).toHaveLength(1);
    expect(audit.entries[0]).toMatchObject({
      actorId: 'fake_user_zee',
      role: 'founder',
      action: 'seller_cancellation_policy_updated',
      entityType: 'seller_account',
      entityId: SELLER_ID,
      before: CURRENT,
      after: NEXT,
    });
  });

  it('refuses a lost concurrent update and writes a corrective entry', async () => {
    const repo = memoryRepo([sellerRow({ status: 'approved' })]);
    const audit = new FakeAuditWriter();
    repo.updateCancellationPolicy = () => Promise.resolve(undefined); // A-06: zero rows

    await expect(call(makeService(repo, audit), SELLER_ID, 'req-13')).rejects.toSatisfy(
      (error: unknown) =>
        error instanceof AppError &&
        error.code === 'SELLER_POLICY_CONFLICT' &&
        error.statusCode === 409,
    );

    expect(audit.entries).toHaveLength(2);
    expect(audit.entries[0]).toMatchObject({
      action: 'seller_cancellation_policy_updated',
      after: NEXT,
    });
    expect(audit.entries[1]).toMatchObject({
      action: 'seller_cancellation_policy_updated',
      before: CURRENT,
      after: null,
    });
  });

  it('does not audit a policy update for an unknown seller', async () => {
    const audit = new FakeAuditWriter();
    const service = makeService(memoryRepo(), audit);

    await expect(call(service, '55555555-5555-4555-8555-555555555555', 'req-14')).rejects.toSatisfy(
      (error: unknown) => error instanceof AppError && error.code === 'NOT_FOUND',
    );

    expect(audit.entries).toHaveLength(0);
  });

  it('fails closed: an audit-write failure aborts before any policy change', async () => {
    const repo = memoryRepo([sellerRow({ status: 'approved' })]);
    const failingAudit: AuditWriterPort = {
      write: () => Promise.reject(new Error('audit store down')),
    };

    await expect(call(makeService(repo, failingAudit), SELLER_ID, 'req-15')).rejects.toThrow(
      'audit store down',
    );

    expect(firstSeller(repo)).toMatchObject({ cancelCutoffHours: 24, cancelPenaltyCents: 1000n });
  });
});

describe('SellerAdminService.getDocumentViewUrl', () => {
  const DOCUMENT_ID = '22222222-2222-4222-8222-222222222222';
  const TARGET = '/v1/admin/sellers/:sellerId/documents/:documentId/view';

  it('signs a five-minute url for the seller-owned document and audits the view', async () => {
    const repo = memoryRepo([sellerRow()], [documentRow()]);
    const audit = new FakeAuditWriter();
    const service = makeService(repo, audit);

    const url = await service.getDocumentViewUrl(
      founder,
      SELLER_ID,
      DOCUMENT_ID,
      'req-9',
      '127.0.0.1',
      TARGET,
    );

    expect(url).toBe('https://storage.invalid/docs/test.pdf?ttl=300');
    expect(audit.entries).toHaveLength(1);
    expect(audit.entries[0]).toMatchObject({
      actorId: 'fake_user_zee',
      role: 'founder',
      action: 'seller_document_viewed',
      entityType: 'seller_document',
      entityId: DOCUMENT_ID,
      before: { sellerAccountId: SELLER_ID, kind: 'fishing_authority' },
      after: { sellerAccountId: SELLER_ID, kind: 'fishing_authority' },
      requestId: 'req-9',
      target: TARGET,
      ip: '127.0.0.1',
    });
  });

  it('refuses a document that does not belong to the seller and audits nothing', async () => {
    const repo = memoryRepo([sellerRow()], [documentRow()]);
    const audit = new FakeAuditWriter();
    const service = makeService(repo, audit);

    await expect(
      service.getDocumentViewUrl(
        founder,
        '77777777-7777-4777-8777-777777777777',
        DOCUMENT_ID,
        'req-10',
        '127.0.0.1',
        TARGET,
      ),
    ).rejects.toSatisfy(
      (error: unknown) => error instanceof AppError && error.code === 'NOT_FOUND',
    );

    expect(audit.entries).toHaveLength(0);
  });

  it('fails closed: an audit-write failure aborts before any url is signed', async () => {
    const repo = memoryRepo([sellerRow()], [documentRow()]);
    const failingAudit: AuditWriterPort = {
      write: () => Promise.reject(new Error('audit store down')),
    };
    const service = new SellerAdminService(repo, failingAudit, nonSigningStorage());

    await expect(
      service.getDocumentViewUrl(founder, SELLER_ID, DOCUMENT_ID, 'req-11', '127.0.0.1', TARGET),
    ).rejects.toThrow('audit store down');
  });
});
