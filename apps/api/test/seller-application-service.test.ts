import { describe, expect, it } from 'vitest';

import { AppError, type SellerApplicationBody } from '@justfishd/contracts';
import type { Role } from '@justfishd/domain';

import { FakeAuditWriter } from '../src/adapters/fake-audit-writer.js';
import type { AuditWriterPort } from '../src/ports/audit-writer.js';
import type {
  SellerApplicationRepositoryPort,
  SellerApplicationRow,
} from '../src/repositories/seller-application-repository.js';
import {
  SellerApplicationService,
  type SellerApplicationActor,
} from '../src/services/seller-application-service.js';

const SELLER_ID = '11111111-1111-4111-8111-111111111111';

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

function body(overrides: Partial<SellerApplicationBody> = {}): SellerApplicationBody {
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

const actor = (role: Role = 'buyer'): SellerApplicationActor => ({
  userId: 'fake_user_alice',
  email: 'alice@example.com',
  role,
});

type CreateResultKind = 'created' | 'abn_taken';
type UpdateResultKind = 'updated' | 'abn_taken' | 'lost';
type SubmitResultKind = 'submitted' | 'lost';

interface MemoryApplicationRepo extends SellerApplicationRepositoryPort {
  rows: SellerApplicationRow[];
  setCreateResult(result: CreateResultKind): void;
  setUpdateResult(result: UpdateResultKind): void;
  setSubmitResult(result: SubmitResultKind): void;
}

function memoryRepo(
  initialRows: SellerApplicationRow[] = [],
  ownerUserId = 'fake_user_alice',
): MemoryApplicationRepo {
  const state = {
    rows: [...initialRows],
    ownerUserId,
    createResult: 'created' as CreateResultKind,
    updateResult: 'updated' as UpdateResultKind,
    submitResult: 'submitted' as SubmitResultKind,
  };
  return {
    get rows() {
      return state.rows;
    },
    setCreateResult(result) {
      state.createResult = result;
    },
    setUpdateResult(result) {
      state.updateResult = result;
    },
    setSubmitResult(result) {
      state.submitResult = result;
    },
    createApplication(input) {
      if (state.createResult === 'abn_taken') {
        return Promise.resolve({ status: 'abn_taken' });
      }
      const created = row({ ...input.application });
      state.rows.push(created);
      state.ownerUserId = input.actor.userId;
      return Promise.resolve({ status: 'created', row: created });
    },
    getOwnByUser(userId) {
      if (userId !== state.ownerUserId) {
        return Promise.resolve(undefined);
      }
      return Promise.resolve(state.rows[0]);
    },
    updateApplication(id, expectedStatus, input) {
      if (state.updateResult !== 'updated') {
        return Promise.resolve({ status: state.updateResult });
      }
      const index = state.rows.findIndex(
        (candidate) => candidate.id === id && candidate.status === expectedStatus,
      );
      if (index === -1) {
        return Promise.resolve({ status: 'lost' });
      }
      const current = state.rows[index];
      if (current === undefined) {
        return Promise.resolve({ status: 'lost' });
      }
      const updated: SellerApplicationRow = { ...current, ...input, updatedAt: new Date() };
      state.rows[index] = updated;
      return Promise.resolve({ status: 'updated', row: updated });
    },
    submitApplication(id, expectedStatus) {
      if (state.submitResult !== 'submitted') {
        return Promise.resolve({ status: state.submitResult });
      }
      const index = state.rows.findIndex(
        (candidate) => candidate.id === id && candidate.status === expectedStatus,
      );
      if (index === -1) {
        return Promise.resolve({ status: 'lost' });
      }
      const current = state.rows[index];
      if (current === undefined) {
        return Promise.resolve({ status: 'lost' });
      }
      const updated: SellerApplicationRow = {
        ...current,
        status: 'pending',
        updatedAt: new Date(),
      };
      state.rows[index] = updated;
      return Promise.resolve({ status: 'submitted', row: updated });
    },
  };
}

function setup(
  options: {
    rows?: SellerApplicationRow[];
    resolverOwns?: boolean;
  } = {},
): {
  service: SellerApplicationService;
  repo: MemoryApplicationRepo;
  audit: FakeAuditWriter;
} {
  const audit = new FakeAuditWriter();
  const repo = memoryRepo(options.rows);
  const resolver = {
    getSellerAccountIdByUserAnyStatus: (userId: string) =>
      Promise.resolve(
        options.resolverOwns === true && userId === 'fake_user_alice' ? SELLER_ID : undefined,
      ),
  };
  return { service: new SellerApplicationService(repo, resolver, audit), repo, audit };
}

const CALL = { requestId: 'req-1', ip: '127.0.0.1', target: '/v1/seller/application' };

describe('SellerApplicationService.create', () => {
  it('creates a draft application and audits the attempt before the write', async () => {
    const { service, repo, audit } = setup();

    const result = await service.create(actor(), body(), CALL.requestId, CALL.ip, CALL.target);

    expect(result).toMatchObject({ abn: '12345678901', status: 'draft' });
    expect(repo.rows).toHaveLength(1);
    expect(repo.rows[0]?.cancelPenaltyCents).toBe(1000n);

    const entries = audit.entries.filter((entry) => entry.action === 'seller_application_created');
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      actorId: 'fake_user_alice',
      role: 'buyer',
      entityType: 'seller_account',
      entityId: null,
      before: null,
      after: { abn: '12345678901', displayName: 'Salty Sue' },
    });
  });

  it('refuses a user who already holds an account and audits nothing', async () => {
    const { service, repo, audit } = setup({ resolverOwns: true });

    await expect(
      service.create(actor(), body(), CALL.requestId, CALL.ip, CALL.target),
    ).rejects.toMatchObject({ code: 'SELLER_ACCOUNT_EXISTS' });

    expect(repo.rows).toHaveLength(0);
    expect(audit.entries).toHaveLength(0);
  });

  it('maps a taken ABN to a corrective entry and the typed 409', async () => {
    const { service, repo, audit } = setup();
    repo.setCreateResult('abn_taken');

    await expect(
      service.create(actor(), body(), CALL.requestId, CALL.ip, CALL.target),
    ).rejects.toMatchObject({ code: 'SELLER_ABN_TAKEN' });

    const entries = audit.entries.filter((entry) => entry.action === 'seller_application_created');
    expect(entries).toHaveLength(2);
    expect(entries[1]).toMatchObject({ before: null, after: null });
    expect(repo.rows).toHaveLength(0);
  });

  it('aborts before the write when the audit store fails (fail-closed)', async () => {
    const repo = memoryRepo();
    const resolver = {
      getSellerAccountIdByUserAnyStatus: () => Promise.resolve(undefined),
    };
    const failing: AuditWriterPort = {
      write: () => Promise.reject(new Error('audit down')),
    };
    const service = new SellerApplicationService(repo, resolver, failing);

    await expect(
      service.create(actor(), body(), CALL.requestId, CALL.ip, CALL.target),
    ).rejects.toThrow('audit down');
    expect(repo.rows).toHaveLength(0);
  });
});

describe('SellerApplicationService.get', () => {
  it('returns the own application at any status', async () => {
    const { service } = setup({ rows: [row({ status: 'pending' })] });

    const result = await service.get(actor());

    expect(result).toMatchObject({
      abn: '12345678901',
      status: 'pending',
      legalName: 'Salty Sue Pty Ltd',
    });
  });

  it('404s without an application', async () => {
    const { service } = setup();

    await expect(service.get(actor())).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});

describe('SellerApplicationService.update', () => {
  it('updates a draft application and audits before/after', async () => {
    const { service, repo, audit } = setup({ rows: [row()] });

    const result = await service.update(
      actor(),
      body({ boatName: 'Wave Dancer' }),
      CALL.requestId,
      CALL.ip,
      CALL.target,
    );

    expect(result).toMatchObject({ boatName: 'Wave Dancer', status: 'draft' });
    expect(repo.rows[0]?.boatName).toBe('Wave Dancer');

    const entries = audit.entries.filter((entry) => entry.action === 'seller_application_updated');
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      entityId: SELLER_ID,
      before: { boatName: null, status: 'draft' },
      after: { boatName: 'Wave Dancer' },
    });
  });

  it('allows editing a rejected application for resubmission', async () => {
    const { service } = setup({ rows: [row({ status: 'rejected' })] });

    const result = await service.update(
      actor(),
      body({ bio: 'Fixed the licence details.' }),
      CALL.requestId,
      CALL.ip,
      CALL.target,
    );

    expect(result).toMatchObject({ status: 'rejected', bio: 'Fixed the licence details.' });
  });

  it.each(['pending', 'approved', 'paused'] as const)(
    'locks a %s application and audits nothing',
    async (status) => {
      const { service, repo, audit } = setup({ rows: [row({ status })] });

      await expect(
        service.update(actor(), body(), CALL.requestId, CALL.ip, CALL.target),
      ).rejects.toMatchObject({ code: 'SELLER_APPLICATION_LOCKED' });

      expect(
        audit.entries.filter((entry) => entry.action === 'seller_application_updated'),
      ).toHaveLength(0);
      expect(repo.rows[0]?.displayName).toBe('Salty Sue');
    },
  );

  it('404s without an application and audits nothing', async () => {
    const { service, audit } = setup();

    await expect(
      service.update(actor(), body(), CALL.requestId, CALL.ip, CALL.target),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(audit.entries).toHaveLength(0);
  });

  it('corrects a lost concurrent update and throws the typed error', async () => {
    const { service, repo, audit } = setup({ rows: [row()] });
    repo.setUpdateResult('lost');

    await expect(
      service.update(actor(), body({ port: 'Southport' }), CALL.requestId, CALL.ip, CALL.target),
    ).rejects.toMatchObject({ code: 'INVALID_SELLER_STATUS_TRANSITION' });

    const entries = audit.entries.filter((entry) => entry.action === 'seller_application_updated');
    expect(entries).toHaveLength(2);
    expect(entries[1]).toMatchObject({
      before: { status: 'draft', port: null },
      after: null,
    });
  });

  it('maps a taken ABN on edit to a corrective entry and the typed 409', async () => {
    const { service, repo, audit } = setup({ rows: [row()] });
    repo.setUpdateResult('abn_taken');

    await expect(
      service.update(actor(), body({ abn: '99999999999' }), CALL.requestId, CALL.ip, CALL.target),
    ).rejects.toMatchObject({ code: 'SELLER_ABN_TAKEN' });

    const entries = audit.entries.filter((entry) => entry.action === 'seller_application_updated');
    expect(entries).toHaveLength(2);
    expect(entries[1]).toMatchObject({ after: null });
  });
});

describe('SellerApplicationService.submit', () => {
  it.each(['draft', 'rejected'] as const)(
    'submits a %s application for review with an audited transition',
    async (status) => {
      const { service, repo, audit } = setup({ rows: [row({ status })] });

      const result = await service.submit(actor(), CALL.requestId, CALL.ip, CALL.target);

      expect(result).toMatchObject({ status: 'pending' });
      expect(repo.rows[0]?.status).toBe('pending');

      const entries = audit.entries.filter(
        (entry) => entry.action === 'seller_application_submitted',
      );
      expect(entries).toHaveLength(1);
      expect(entries[0]).toMatchObject({
        entityId: SELLER_ID,
        before: { status },
        after: { status: 'pending' },
      });
    },
  );

  it.each(['pending', 'approved', 'paused'] as const)(
    'refuses to submit a %s application, auditing the denied attempt',
    async (status) => {
      const { service, audit } = setup({ rows: [row({ status })] });

      await expect(
        service.submit(actor(), CALL.requestId, CALL.ip, CALL.target),
      ).rejects.toMatchObject({ code: 'INVALID_SELLER_STATUS_TRANSITION' });

      const entries = audit.entries.filter(
        (entry) => entry.action === 'seller_application_submitted',
      );
      expect(entries).toHaveLength(1);
      expect(entries[0]).toMatchObject({ before: { status }, after: null });
    },
  );

  it('404s without an application', async () => {
    const { service } = setup();

    await expect(
      service.submit(actor(), CALL.requestId, CALL.ip, CALL.target),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('corrects a lost concurrent submission and throws the typed error', async () => {
    const { service, repo, audit } = setup({ rows: [row()] });
    repo.setSubmitResult('lost');

    await expect(
      service.submit(actor(), CALL.requestId, CALL.ip, CALL.target),
    ).rejects.toMatchObject({ code: 'INVALID_SELLER_STATUS_TRANSITION' });

    const entries = audit.entries.filter(
      (entry) => entry.action === 'seller_application_submitted',
    );
    expect(entries).toHaveLength(2);
    expect(entries[1]).toMatchObject({ before: { status: 'draft' }, after: null });
  });
});

describe('AppError typing', () => {
  it('keeps the application errors in the shared envelope', () => {
    expect(new AppError('SELLER_ABN_TAKEN', 'x').statusCode).toBe(409);
    expect(new AppError('SELLER_ACCOUNT_EXISTS', 'x').statusCode).toBe(409);
    expect(new AppError('SELLER_APPLICATION_LOCKED', 'x').statusCode).toBe(409);
  });
});
