import type { SellerStatus } from '@justfishd/domain';
import { and, desc, eq, sql } from 'drizzle-orm';

import type { Db } from '../db/client.js';
import { sellerAccounts, sellerDocuments } from '../db/schema.js';

export type SellerAccountRow = typeof sellerAccounts.$inferSelect;
export type SellerDocumentRow = typeof sellerDocuments.$inferSelect;

export interface SellerListOptions {
  status: SellerStatus | undefined;
  after: { createdAt: Date; id: string } | undefined;
  limit: number;
}

export class SellerAdminRepository {
  constructor(private readonly db: Db) {}

  async listSellers(
    options: SellerListOptions,
  ): Promise<{ sellers: SellerAccountRow[]; hasMore: boolean }> {
    const rows = await this.db
      .select()
      .from(sellerAccounts)
      .where(
        and(
          options.after === undefined
            ? undefined
            : sql`(${sellerAccounts.createdAt}, ${sellerAccounts.id}) < (${options.after.createdAt.toISOString()}::timestamptz, ${options.after.id}::uuid)`,
          options.status === undefined ? undefined : eq(sellerAccounts.status, options.status),
        ),
      )
      .orderBy(desc(sellerAccounts.createdAt), desc(sellerAccounts.id))
      .limit(options.limit + 1);
    return {
      sellers: rows.slice(0, options.limit),
      hasMore: rows.length > options.limit,
    };
  }

  async getSeller(id: string): Promise<SellerAccountRow | undefined> {
    const rows = await this.db.select().from(sellerAccounts).where(eq(sellerAccounts.id, id));
    return rows[0];
  }

  async listDocuments(sellerAccountId: string): Promise<SellerDocumentRow[]> {
    return this.db
      .select()
      .from(sellerDocuments)
      .where(eq(sellerDocuments.sellerAccountId, sellerAccountId))
      .orderBy(sellerDocuments.createdAt);
  }

  // Founder document review (audit Medium 2b): the document must belong to
  // the seller — ownership is part of the WHERE clause, never checked after
  // the fact in route code.
  async getDocument(
    sellerAccountId: string,
    documentId: string,
  ): Promise<SellerDocumentRow | undefined> {
    const rows = await this.db
      .select()
      .from(sellerDocuments)
      .where(
        and(
          eq(sellerDocuments.id, documentId),
          eq(sellerDocuments.sellerAccountId, sellerAccountId),
        ),
      );
    return rows[0];
  }

  // Conditional status update: the WHERE clause pins the expected current
  // status, so concurrent transitions cannot both succeed.
  async transitionStatus(
    id: string,
    from: SellerStatus,
    to: SellerStatus,
    approvedBy: string | undefined,
  ): Promise<SellerAccountRow | undefined> {
    const rows = await this.db
      .update(sellerAccounts)
      .set(
        to === 'approved' && approvedBy !== undefined
          ? { status: to, approvedAt: new Date(), approvedBy, updatedAt: new Date() }
          : { status: to, updatedAt: new Date() },
      )
      .where(and(eq(sellerAccounts.id, id), eq(sellerAccounts.status, from)))
      .returning();
    return rows[0];
  }

  // Conditional policy update (F-1): the WHERE clause pins the reviewed
  // values, so a concurrent change loses instead of overwriting (A-06).
  async updateCancellationPolicy(
    id: string,
    expected: { cancelCutoffHours: number; cancelPenaltyCents: bigint },
    next: { cancelCutoffHours: number; cancelPenaltyCents: bigint },
  ): Promise<SellerAccountRow | undefined> {
    const rows = await this.db
      .update(sellerAccounts)
      .set({
        cancelCutoffHours: next.cancelCutoffHours,
        cancelPenaltyCents: next.cancelPenaltyCents,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(sellerAccounts.id, id),
          eq(sellerAccounts.cancelCutoffHours, expected.cancelCutoffHours),
          eq(sellerAccounts.cancelPenaltyCents, expected.cancelPenaltyCents),
        ),
      )
      .returning();
    return rows[0];
  }
}
