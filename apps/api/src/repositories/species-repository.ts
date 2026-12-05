import { asc, eq } from 'drizzle-orm';

import type { Db } from '../db/client.js';
import { species } from '../db/schema.js';

export type SpeciesRow = typeof species.$inferSelect;

export type SpeciesCreateResult =
  { status: 'created'; row: SpeciesRow } | { status: 'name_exists' };

export type SpeciesUpdateResult =
  { status: 'updated'; row: SpeciesRow } | { status: 'name_exists' } | { status: 'not_found' };

export class SpeciesRepository {
  constructor(private readonly db: Db) {}

  async listActive(): Promise<SpeciesRow[]> {
    return this.db
      .select()
      .from(species)
      .where(eq(species.active, true))
      .orderBy(asc(species.name));
  }

  async listAll(): Promise<SpeciesRow[]> {
    return this.db.select().from(species).orderBy(asc(species.name));
  }

  async getByName(name: string): Promise<SpeciesRow | undefined> {
    const rows = await this.db.select().from(species).where(eq(species.name, name)).limit(1);
    return rows[0];
  }

  async getById(id: string): Promise<SpeciesRow | undefined> {
    const rows = await this.db.select().from(species).where(eq(species.id, id)).limit(1);
    return rows[0];
  }

  async create(input: {
    name: string;
    active: boolean;
    handlingNote: string | null;
    cookingTip: string | null;
    symbol: string | null;
  }): Promise<SpeciesCreateResult> {
    try {
      const rows = await this.db.insert(species).values(input).returning();
      const row = rows[0];
      if (row === undefined) {
        throw new Error('expected inserted species row');
      }
      return { status: 'created', row };
    } catch (error) {
      if (isUniqueViolation(error)) {
        return { status: 'name_exists' };
      }
      throw error;
    }
  }

  async update(
    id: string,
    input: {
      name: string;
      active: boolean;
      handlingNote: string | null;
      cookingTip: string | null;
      symbol: string | null;
    },
  ): Promise<SpeciesUpdateResult> {
    try {
      const rows = await this.db
        .update(species)
        .set({ ...input, updatedAt: new Date() })
        .where(eq(species.id, id))
        .returning();
      const row = rows[0];
      if (row === undefined) {
        return { status: 'not_found' };
      }
      return { status: 'updated', row };
    } catch (error) {
      if (isUniqueViolation(error)) {
        return { status: 'name_exists' };
      }
      throw error;
    }
  }
}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'cause' in error &&
    typeof (error as { cause?: unknown }).cause === 'object' &&
    (error as { cause: { code?: string } | null }).cause !== null &&
    (error as { cause: { code?: string } }).cause.code === '23505'
  );
}
