import { eq } from 'drizzle-orm';

import type { SellerStatus } from '@justfishd/domain';

import type { Db } from '../db/client.js';
import { sellerAccounts } from '../db/schema.js';

export type SellerProfileRow = typeof sellerAccounts.$inferSelect;

export interface SellerProfileUpdateInput {
  displayName: string;
  tradingName: string | null;
  boatName: string | null;
  port: string | null;
  primaryMethod: 'line' | 'net' | 'other';
  bio: string | null;
  cancelCutoffHours: number;
  cancelPenaltyCents: bigint;
}

// Seller-editable profile fields only; legal name, ABN and status are
// founder-verified identity data and never written here (TB.4).
export class SellerProfileRepository {
  constructor(private readonly db: Db) {}

  async getProfile(sellerAccountId: string): Promise<SellerProfileRow | undefined> {
    const rows = await this.db
      .select()
      .from(sellerAccounts)
      .where(eq(sellerAccounts.id, sellerAccountId))
      .limit(1);
    return rows[0];
  }

  async getStatus(sellerAccountId: string): Promise<SellerStatus | undefined> {
    const rows = await this.db
      .select({ status: sellerAccounts.status })
      .from(sellerAccounts)
      .where(eq(sellerAccounts.id, sellerAccountId))
      .limit(1);
    return rows[0]?.status;
  }

  async updateProfile(
    sellerAccountId: string,
    input: SellerProfileUpdateInput,
  ): Promise<SellerProfileRow | undefined> {
    const rows = await this.db
      .update(sellerAccounts)
      .set({ ...input, updatedAt: new Date() })
      .where(eq(sellerAccounts.id, sellerAccountId))
      .returning();
    return rows[0];
  }
}
