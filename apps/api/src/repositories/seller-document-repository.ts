import { asc, eq } from 'drizzle-orm';

import type { SellerDocumentKind } from '@justfishd/domain';

import type { Db } from '../db/client.js';
import { sellerDocuments } from '../db/schema.js';

export type SellerDocumentRow = typeof sellerDocuments.$inferSelect;

export class SellerDocumentRepository {
  constructor(private readonly db: Db) {}

  async create(input: {
    sellerAccountId: string;
    kind: SellerDocumentKind;
    storageKey: string;
    mime: string;
    sizeBytes: number;
    checksum: string;
    validUntil: Date;
    uploadedBy: string;
  }): Promise<SellerDocumentRow> {
    const rows = await this.db.insert(sellerDocuments).values(input).returning();
    const row = rows[0];
    if (row === undefined) {
      throw new Error('expected inserted document row');
    }
    return row;
  }

  async listBySeller(sellerAccountId: string): Promise<SellerDocumentRow[]> {
    return this.db
      .select()
      .from(sellerDocuments)
      .where(eq(sellerDocuments.sellerAccountId, sellerAccountId))
      .orderBy(asc(sellerDocuments.createdAt));
  }
}
