import { config as loadDotenv } from 'dotenv';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';

import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { eq } from 'drizzle-orm';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import * as schema from '../src/db/schema.js';
import { SpeciesRepository } from '../src/repositories/species-repository.js';

loadDotenv({ path: resolve(import.meta.dirname, '../../../.env') });

const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;

const describeWithDb = TEST_DATABASE_URL ? describe : describe.skip;

describeWithDb('SpeciesRepository (real Postgres)', () => {
  let pool: Pool;
  let repo: SpeciesRepository;
  let db: ReturnType<typeof drizzle<typeof schema>>;

  beforeAll(async () => {
    pool = new Pool({ connectionString: TEST_DATABASE_URL, max: 5 });
    db = drizzle(pool, { schema });
    await migrate(db, { migrationsFolder: resolve(import.meta.dirname, '../drizzle') });
    repo = new SpeciesRepository(db);
  });

  beforeEach(async () => {
    await pool.query('TRUNCATE TABLE species RESTART IDENTITY CASCADE');
  });

  afterAll(async () => {
    await pool.end();
  });

  it('creates rows and lists active species ordered by name', async () => {
    const created = await repo.create({
      name: `Zulu ${randomUUID()}`,
      active: true,
      handlingNote: null,
      cookingTip: null,
      symbol: null,
    });
    expect(created.status).toBe('created');
    await repo.create({
      name: `Alpha ${randomUUID()}`,
      active: true,
      handlingNote: null,
      cookingTip: null,
      symbol: null,
    });
    await repo.create({
      name: `Middle ${randomUUID()}`,
      active: false,
      handlingNote: null,
      cookingTip: null,
      symbol: null,
    });

    const active = await repo.listActive();
    expect(active.every((row) => row.active)).toBe(true);
    expect(active.map((row) => row.name)).toEqual([
      expect.stringMatching(/^Alpha /),
      expect.stringMatching(/^Zulu /),
    ]);

    const all = await repo.listAll();
    expect(all).toHaveLength(3);
  });

  it('maps unique-name violations to name_exists on create', async () => {
    const name = `Dup ${randomUUID()}`;
    await repo.create({ name, active: true, handlingNote: null, cookingTip: null, symbol: null });

    const duplicate = await repo.create({
      name,
      active: false,
      handlingNote: null,
      cookingTip: null,
      symbol: null,
    });
    expect(duplicate.status).toBe('name_exists');
    expect(await repo.listAll()).toHaveLength(1);
  });

  it('updates a row and reports missing rows', async () => {
    const created = await repo.create({
      name: `First ${randomUUID()}`,
      active: true,
      handlingNote: null,
      cookingTip: null,
      symbol: null,
    });
    if (created.status !== 'created') {
      throw new Error('expected created row');
    }

    const before = new Date('2026-11-10T00:00:00.000Z');
    await db
      .update(schema.species)
      .set({ updatedAt: before })
      .where(eq(schema.species.id, created.row.id));

    const updated = await repo.update(created.row.id, {
      name: created.row.name,
      active: false,
      handlingNote: 'Keep chilled',
      cookingTip: null,
      symbol: null,
    });
    expect(updated.status).toBe('updated');
    if (updated.status === 'updated') {
      expect(updated.row.active).toBe(false);
      expect(updated.row.handlingNote).toBe('Keep chilled');
      expect(updated.row.updatedAt.getTime()).toBeGreaterThan(before.getTime());
    }

    const missing = await repo.update(randomUUID(), {
      name: 'Anything',
      active: true,
      handlingNote: null,
      cookingTip: null,
      symbol: null,
    });
    expect(missing.status).toBe('not_found');
  });

  it('maps a rename to an existing name to name_exists on update', async () => {
    const first = await repo.create({
      name: `Rename A ${randomUUID()}`,
      active: true,
      handlingNote: null,
      cookingTip: null,
      symbol: null,
    });
    const second = await repo.create({
      name: `Rename B ${randomUUID()}`,
      active: true,
      handlingNote: null,
      cookingTip: null,
      symbol: null,
    });
    if (first.status !== 'created' || second.status !== 'created') {
      throw new Error('expected created rows');
    }

    const result = await repo.update(first.row.id, {
      name: second.row.name,
      active: true,
      handlingNote: null,
      cookingTip: null,
      symbol: null,
    });
    expect(result.status).toBe('name_exists');
  });

  it('relies on the database to refuse over-long names and notes', async () => {
    await expect(
      db.insert(schema.species).values({
        name: 'x'.repeat(121),
        active: true,
        handlingNote: null,
        cookingTip: null,
        symbol: null,
      }),
    ).rejects.toSatisfy((error: unknown) => {
      const cause = error instanceof Error ? error.cause : undefined;
      return cause instanceof Error && cause.message.includes('species_name_bounds');
    });

    await expect(
      db.insert(schema.species).values({
        name: `Note ${randomUUID()}`,
        active: true,
        handlingNote: 'y'.repeat(281),
        cookingTip: null,
        symbol: null,
      }),
    ).rejects.toSatisfy((error: unknown) => {
      const cause = error instanceof Error ? error.cause : undefined;
      return cause instanceof Error && cause.message.includes('species_handling_note_bounds');
    });
  });

  it('bounds the fishery symbol to 1-8 characters and accepts null (TB.5)', async () => {
    await expect(
      db.insert(schema.species).values({
        name: `Symbol ${randomUUID()}`,
        active: true,
        handlingNote: null,
        cookingTip: null,
        symbol: 'L'.repeat(9),
      }),
    ).rejects.toSatisfy((error: unknown) => {
      const cause = error instanceof Error ? error.cause : undefined;
      return cause instanceof Error && cause.message.includes('species_symbol_bounds');
    });

    await expect(
      db.insert(schema.species).values({
        name: `Symbol ${randomUUID()}`,
        active: true,
        handlingNote: null,
        cookingTip: null,
        symbol: '',
      }),
    ).rejects.toSatisfy((error: unknown) => {
      const cause = error instanceof Error ? error.cause : undefined;
      return cause instanceof Error && cause.message.includes('species_symbol_bounds');
    });

    const withSymbol = await db
      .insert(schema.species)
      .values({
        name: `Symbol ${randomUUID()}`,
        active: true,
        handlingNote: null,
        cookingTip: null,
        symbol: 'L1',
      })
      .returning();
    expect(withSymbol[0]?.symbol).toBe('L1');

    const withoutSymbol = await db
      .insert(schema.species)
      .values({
        name: `Symbol ${randomUUID()}`,
        active: true,
        handlingNote: null,
        cookingTip: null,
        symbol: null,
      })
      .returning();
    expect(withoutSymbol[0]?.symbol).toBeNull();
  });
});
