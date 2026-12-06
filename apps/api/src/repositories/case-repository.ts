import type { CaseType } from '@justfishd/domain';
import { asc, eq } from 'drizzle-orm';

import type { Db } from '../db/client.js';
import { cases, users } from '../db/schema.js';

export type CaseRow = typeof cases.$inferSelect;

export interface CaseCreateInput {
  orderId: string;
  type: CaseType;
  // Auth subject of the opener; undefined for platform-opened cases
  // (e.g. stripe_dispute).
  openedBy?: { id: string };
  statement?: string;
  photoKey?: string;
}

export interface CaseRepositoryPort {
  create(input: CaseCreateInput): Promise<CaseRow>;
  listForOrder(orderId: string): Promise<CaseRow[]>;
}

export class CaseRepository implements CaseRepositoryPort {
  constructor(private readonly db: Db) {}

  async create(input: CaseCreateInput): Promise<CaseRow> {
    let openedByUserId: string | undefined;
    if (input.openedBy !== undefined) {
      const rows = await this.db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.authSubject, input.openedBy.id))
        .limit(1);
      const user = rows[0];
      if (user === undefined) {
        throw new Error('expected users row for case opener');
      }
      openedByUserId = user.id;
    }
    const inserted = await this.db
      .insert(cases)
      .values({
        orderId: input.orderId,
        type: input.type,
        openedByUserId,
        statement: input.statement,
        photoKey: input.photoKey,
      })
      .returning();
    const row = inserted[0];
    if (row === undefined) {
      throw new Error('expected inserted case row');
    }
    return row;
  }

  async listForOrder(orderId: string): Promise<CaseRow[]> {
    return this.db
      .select()
      .from(cases)
      .where(eq(cases.orderId, orderId))
      .orderBy(asc(cases.createdAt), asc(cases.id));
  }
}
