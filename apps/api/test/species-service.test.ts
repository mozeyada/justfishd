import { describe, expect, it } from 'vitest';

import { AppError } from '@justfishd/contracts';

import { FakeAuditWriter } from '../src/adapters/fake-audit-writer.js';
import type { AuditWriterPort } from '../src/ports/audit-writer.js';
import type { SpeciesRow } from '../src/repositories/species-repository.js';
import {
  SpeciesService,
  type SpeciesAdminActor,
  type SpeciesRepositoryPort,
} from '../src/services/species-service.js';

const founder: SpeciesAdminActor = {
  userId: 'fake_user_zee',
  email: 'zee@example.com',
  role: 'founder',
};

const SPECIES_ID = '11111111-1111-4111-8111-111111111111';

function speciesRow(overrides: Partial<SpeciesRow> = {}): SpeciesRow {
  return {
    id: SPECIES_ID,
    name: 'Snapper',
    active: true,
    symbol: null,
    handlingNote: null,
    cookingTip: null,
    createdAt: new Date('2026-11-20T00:00:00.000Z'),
    updatedAt: new Date('2026-11-20T00:00:00.000Z'),
    ...overrides,
  };
}

interface MemorySpeciesRepo extends SpeciesRepositoryPort {
  rows: SpeciesRow[];
}

function memoryRepo(rows: SpeciesRow[] = []): MemorySpeciesRepo {
  return {
    rows,
    listActive() {
      return Promise.resolve(this.rows.filter((row) => row.active));
    },
    listAll() {
      return Promise.resolve([...this.rows]);
    },
    getByName(name) {
      return Promise.resolve(this.rows.find((row) => row.name === name));
    },
    getById(id) {
      return Promise.resolve(this.rows.find((row) => row.id === id));
    },
    create({ name, active, handlingNote, cookingTip, symbol }) {
      const row: SpeciesRow = {
        id: `22222222-2222-4222-8222-${String(this.rows.length).padStart(12, '0')}`,
        name,
        active,
        symbol,
        handlingNote,
        cookingTip,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      this.rows.push(row);
      return Promise.resolve({ status: 'created', row });
    },
    update(id, next) {
      const current = this.rows.find((row) => row.id === id);
      if (current === undefined) {
        return Promise.resolve({ status: 'not_found' });
      }
      const row: SpeciesRow = { ...current, ...next };
      this.rows = this.rows.map((candidate) => (candidate.id === id ? row : candidate));
      return Promise.resolve({ status: 'updated', row });
    },
  };
}

function service(
  repo: MemorySpeciesRepo,
  audit: AuditWriterPort = new FakeAuditWriter(),
): SpeciesService {
  return new SpeciesService(repo, audit);
}

describe('SpeciesService lists', () => {
  it('lists only active species publicly, without the active flag', async () => {
    const repo = memoryRepo([
      speciesRow(),
      speciesRow({
        id: '33333333-3333-4333-8333-333333333333',
        name: 'Coral Trout',
        active: false,
      }),
    ]);

    const result = await service(repo).listActive();

    expect(result.species).toEqual([
      { id: SPECIES_ID, name: 'Snapper', handlingNote: null, cookingTip: null },
    ]);
  });

  it('lists all species for the admin including the active flag', async () => {
    const repo = memoryRepo([
      speciesRow({ active: false }),
      speciesRow({ id: '33333333-3333-4333-8333-333333333333', name: 'Coral Trout' }),
    ]);

    const result = await service(repo).adminList();

    expect(result.species.map((row) => row.name).sort()).toEqual(['Coral Trout', 'Snapper']);
    expect(result.species.find((row) => row.name === 'Snapper')?.active).toBe(false);
  });
});

describe('SpeciesService adminUpsert', () => {
  it('creates a species and audits the change', async () => {
    const repo = memoryRepo();
    const audit = new FakeAuditWriter();

    const result = await service(repo, audit).adminUpsert(
      founder,
      undefined,
      {
        name: 'Snapper',
        active: true,
        handlingNote: null,
        cookingTip: 'Best grilled',
        symbol: null,
      },
      'req-1',
      '127.0.0.1',
      '/v1/admin/species',
    );

    expect(result).toMatchObject({ name: 'Snapper', active: true, cookingTip: 'Best grilled' });
    expect(repo.rows).toHaveLength(1);
    expect(audit.entries).toHaveLength(1);
    expect(audit.entries[0]).toMatchObject({
      action: 'species_created',
      entityType: 'species',
      entityId: null,
      before: null,
      after: { name: 'Snapper', active: true },
    });
  });

  it('rejects a duplicate name with SPECIES_EXISTS before auditing', async () => {
    const repo = memoryRepo([speciesRow()]);
    const audit = new FakeAuditWriter();

    await expect(
      service(repo, audit).adminUpsert(
        founder,
        undefined,
        { name: 'Snapper', active: true, handlingNote: null, cookingTip: null, symbol: null },
        'req-2',
        '127.0.0.1',
        '/t',
      ),
    ).rejects.toSatisfy(
      (error: unknown) =>
        error instanceof AppError && error.code === 'SPECIES_EXISTS' && error.statusCode === 409,
    );
    expect(repo.rows).toHaveLength(1);
    expect(audit.entries).toHaveLength(0);
  });

  it('reports a lost create race as SPECIES_EXISTS and corrects the optimistic entry (A-06)', async () => {
    const repo = memoryRepo();
    repo.create = () => Promise.resolve({ status: 'name_exists' });
    const audit = new FakeAuditWriter();

    await expect(
      service(repo, audit).adminUpsert(
        founder,
        undefined,
        { name: 'Snapper', active: true, handlingNote: null, cookingTip: null, symbol: null },
        'req-3',
        '127.0.0.1',
        '/t',
      ),
    ).rejects.toSatisfy(
      (error: unknown) => error instanceof AppError && error.code === 'SPECIES_EXISTS',
    );
    expect(audit.entries).toHaveLength(2);
    expect(audit.entries[0]).toMatchObject({
      action: 'species_created',
      before: null,
      after: { name: 'Snapper', active: true },
    });
    expect(audit.entries[1]).toMatchObject({
      action: 'species_created',
      before: null,
      after: null,
    });
  });

  it('updates a species and audits before and after states', async () => {
    const repo = memoryRepo([speciesRow({ handlingNote: 'Keep chilled', active: true })]);
    const audit = new FakeAuditWriter();

    const result = await service(repo, audit).adminUpsert(
      founder,
      SPECIES_ID,
      {
        name: 'Snapper',
        active: false,
        handlingNote: 'Keep chilled',
        cookingTip: null,
        symbol: null,
      },
      'req-4',
      '127.0.0.1',
      '/v1/admin/species/:speciesId',
    );

    expect(result).toMatchObject({ id: SPECIES_ID, active: false });
    expect(audit.entries[0]).toMatchObject({
      action: 'species_updated',
      entityType: 'species',
      entityId: SPECIES_ID,
      before: {
        name: 'Snapper',
        active: true,
        handlingNote: 'Keep chilled',
        cookingTip: null,
        symbol: null,
      },
      after: {
        name: 'Snapper',
        active: false,
        handlingNote: 'Keep chilled',
        cookingTip: null,
        symbol: null,
      },
    });
  });

  it('reports an unknown update target as NOT_FOUND without auditing', async () => {
    const repo = memoryRepo();
    const audit = new FakeAuditWriter();

    await expect(
      service(repo, audit).adminUpsert(
        founder,
        SPECIES_ID,
        { name: 'Snapper', active: true, handlingNote: null, cookingTip: null, symbol: null },
        'req-5',
        '127.0.0.1',
        '/t',
      ),
    ).rejects.toSatisfy(
      (error: unknown) => error instanceof AppError && error.code === 'NOT_FOUND',
    );
    expect(audit.entries).toHaveLength(0);
  });

  it('rejects a rename to an existing name with SPECIES_EXISTS', async () => {
    const repo = memoryRepo([
      speciesRow({ name: 'Snapper' }),
      speciesRow({ id: '33333333-3333-4333-8333-333333333333', name: 'Coral Trout' }),
    ]);

    await expect(
      service(repo).adminUpsert(
        founder,
        SPECIES_ID,
        { name: 'Coral Trout', active: true, handlingNote: null, cookingTip: null, symbol: null },
        'req-6',
        '127.0.0.1',
        '/t',
      ),
    ).rejects.toSatisfy(
      (error: unknown) => error instanceof AppError && error.code === 'SPECIES_EXISTS',
    );
  });

  it.each([
    ['name_exists', 'SPECIES_EXISTS'],
    ['not_found', 'NOT_FOUND'],
  ] as const)(
    'reports a lost update race (%s) and corrects the optimistic entry (A-06)',
    async (repoStatus, errorCode) => {
      const repo = memoryRepo([speciesRow()]);
      repo.update = () => Promise.resolve({ status: repoStatus });
      const audit = new FakeAuditWriter();

      await expect(
        service(repo, audit).adminUpsert(
          founder,
          SPECIES_ID,
          { name: 'Snapper', active: false, handlingNote: null, cookingTip: null, symbol: null },
          'req-6b',
          '127.0.0.1',
          '/t',
        ),
      ).rejects.toSatisfy(
        (error: unknown) => error instanceof AppError && error.code === errorCode,
      );
      expect(audit.entries).toHaveLength(2);
      expect(audit.entries[0]).toMatchObject({
        action: 'species_updated',
        before: { name: 'Snapper', active: true },
        after: { name: 'Snapper', active: false },
      });
      expect(audit.entries[1]).toMatchObject({
        action: 'species_updated',
        before: { name: 'Snapper', active: true },
        after: null,
      });
    },
  );

  it('fails closed: an audit-write failure aborts the creation', async () => {
    const repo = memoryRepo();
    const failingAudit: AuditWriterPort = {
      write: () => Promise.reject(new Error('audit store down')),
    };

    await expect(
      service(repo, failingAudit).adminUpsert(
        founder,
        undefined,
        { name: 'Snapper', active: true, handlingNote: null, cookingTip: null, symbol: null },
        'req-7',
        '127.0.0.1',
        '/t',
      ),
    ).rejects.toThrow('audit store down');

    expect(repo.rows).toHaveLength(0);
  });
});
