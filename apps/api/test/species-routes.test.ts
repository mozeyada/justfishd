import { describe, expect, it } from 'vitest';

import { speciesAdminListResponseSchema } from '@justfishd/contracts';

import { FakeAuditWriter } from '../src/adapters/fake-audit-writer.js';
import { buildApp } from '../src/app.js';
import type { Env } from '../src/env.js';
import type { SpeciesRow } from '../src/repositories/species-repository.js';
import { SpeciesService } from '../src/services/species-service.js';
import type { SpeciesRepositoryPort } from '../src/services/species-service.js';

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

const SPECIES_ID = '11111111-1111-4111-8111-111111111111';

const samMembership = {
  isApprovedMember: (userId: string) => Promise.resolve(userId === 'fake_user_sam'),
  getSellerAccountIdByUser: (_userId: string) => Promise.resolve(undefined),
};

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

async function buildSpeciesApp(repo: MemorySpeciesRepo): Promise<{
  app: Awaited<ReturnType<typeof buildApp>>;
  audit: FakeAuditWriter;
}> {
  const audit = new FakeAuditWriter();
  const app = await buildApp(env, {
    sellerMembership: samMembership,
    auditWriter: audit,
    speciesService: new SpeciesService(repo, audit),
  });
  return { app, audit };
}

describe('public species route', () => {
  it('lists active species without auth', async () => {
    const repo = memoryRepo([
      speciesRow(),
      speciesRow({
        id: '33333333-3333-4333-8333-333333333333',
        name: 'Coral Trout',
        active: false,
      }),
    ]);
    const { app } = await buildSpeciesApp(repo);

    const res = await app.inject({ method: 'GET', url: '/v1/species' });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      species: [{ id: SPECIES_ID, name: 'Snapper', handlingNote: null, cookingTip: null }],
    });

    await app.close();
  });
});

describe('admin species routes', () => {
  it('creates a species through the founder route and audits it', async () => {
    const { app, audit } = await buildSpeciesApp(memoryRepo());

    const res = await app.inject({
      method: 'POST',
      url: '/v1/admin/species',
      headers: founder,
      payload: { name: 'Snapper', active: true, cookingTip: 'Best grilled' },
    });

    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({ name: 'Snapper', active: true, cookingTip: 'Best grilled' });
    expect(audit.entries).toHaveLength(2);
    expect(audit.entries[0]).toMatchObject({ action: 'founder_access_granted' });
    expect(audit.entries[1]).toMatchObject({
      action: 'species_created',
      entityType: 'species',
      entityId: null,
      after: { name: 'Snapper', active: true },
    });

    await app.close();
  });

  it('reports a duplicate species name as a typed 409', async () => {
    const { app } = await buildSpeciesApp(memoryRepo([speciesRow()]));

    const res = await app.inject({
      method: 'POST',
      url: '/v1/admin/species',
      headers: founder,
      payload: { name: 'Snapper', active: true },
    });

    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ code: 'SPECIES_EXISTS' });

    await app.close();
  });

  it('updates a species through the founder route and audits before/after', async () => {
    const { app, audit } = await buildSpeciesApp(
      memoryRepo([speciesRow({ handlingNote: 'Keep chilled' })]),
    );

    const res = await app.inject({
      method: 'PUT',
      url: `/v1/admin/species/${SPECIES_ID}`,
      headers: founder,
      payload: { name: 'Snapper', active: false, handlingNote: 'Keep chilled' },
    });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ id: SPECIES_ID, active: false });
    expect(audit.entries[1]).toMatchObject({
      action: 'species_updated',
      entityId: SPECIES_ID,
      before: { name: 'Snapper', active: true, handlingNote: 'Keep chilled' },
      after: { name: 'Snapper', active: false, handlingNote: 'Keep chilled' },
    });

    await app.close();
  });

  it('reports an unknown update target as a typed 404', async () => {
    const { app } = await buildSpeciesApp(memoryRepo());

    const res = await app.inject({
      method: 'PUT',
      url: `/v1/admin/species/${SPECIES_ID}`,
      headers: founder,
      payload: { name: 'Snapper', active: true },
    });

    expect(res.statusCode).toBe(404);
    expect(res.json()).toMatchObject({ code: 'NOT_FOUND' });

    await app.close();
  });

  it('lists all species for the founder with the active flag', async () => {
    const repo = memoryRepo([
      speciesRow({ active: false }),
      speciesRow({
        id: '33333333-3333-4333-8333-333333333333',
        name: 'Coral Trout',
      }),
    ]);
    const { app } = await buildSpeciesApp(repo);

    const res = await app.inject({ method: 'GET', url: '/v1/admin/species', headers: founder });

    expect(res.statusCode).toBe(200);
    const body = speciesAdminListResponseSchema.parse(res.json());
    expect(body.species).toHaveLength(2);
    expect(body.species.find((row) => row.name === 'Snapper')?.active).toBe(false);
    expect(body.species.find((row) => row.name === 'Coral Trout')?.active).toBe(true);

    await app.close();
  });

  it('denies buyers, sellers and anonymous callers on the admin routes', async () => {
    const { app } = await buildSpeciesApp(memoryRepo());

    const buyerAttempt = await app.inject({
      method: 'GET',
      url: '/v1/admin/species',
      headers: buyer,
    });
    expect(buyerAttempt.statusCode).toBe(403);

    const sellerAttempt = await app.inject({
      method: 'POST',
      url: '/v1/admin/species',
      headers: seller,
      payload: { name: 'Snapper', active: true },
    });
    expect(sellerAttempt.statusCode).toBe(403);

    const anonymous = await app.inject({ method: 'GET', url: '/v1/admin/species' });
    expect(anonymous.statusCode).toBe(401);

    await app.close();
  });
});
