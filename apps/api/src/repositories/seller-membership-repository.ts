import { and, eq } from 'drizzle-orm';

import type { Db } from '../db/client.js';
import { sellerAccounts, sellerMembers, users } from '../db/schema.js';
import type { SellerMembershipRepositoryPort } from '../services/role-resolver.js';

export class PostgresSellerMembershipRepository implements SellerMembershipRepositoryPort {
  constructor(private readonly db: Db) {}

  async isApprovedMember(userId: string): Promise<boolean> {
    // userId is the Clerk auth subject; users.id is an internal uuid.
    const rows = await this.db
      .select({ id: sellerMembers.id })
      .from(sellerMembers)
      .innerJoin(sellerAccounts, eq(sellerMembers.sellerAccountId, sellerAccounts.id))
      .innerJoin(users, eq(sellerMembers.userId, users.id))
      .where(and(eq(users.authSubject, userId), eq(sellerAccounts.status, 'approved')))
      .limit(1);
    return rows.length > 0;
  }

  async getSellerAccountIdByUser(userId: string): Promise<string | undefined> {
    const rows = await this.db
      .select({ sellerAccountId: sellerMembers.sellerAccountId })
      .from(sellerMembers)
      .innerJoin(sellerAccounts, eq(sellerMembers.sellerAccountId, sellerAccounts.id))
      .innerJoin(users, eq(sellerMembers.userId, users.id))
      .where(and(eq(users.authSubject, userId), eq(sellerAccounts.status, 'approved')))
      .limit(1);
    return rows[0]?.sellerAccountId;
  }

  // Ownership resolution without the approved-status filter: a paused seller
  // keeps access to resources they own (e.g. cancelling their own listings),
  // while approved-only gates still use getSellerAccountIdByUser.
  async getSellerAccountIdByUserAnyStatus(userId: string): Promise<string | undefined> {
    const rows = await this.db
      .select({ sellerAccountId: sellerMembers.sellerAccountId })
      .from(sellerMembers)
      .innerJoin(sellerAccounts, eq(sellerMembers.sellerAccountId, sellerAccounts.id))
      .innerJoin(users, eq(sellerMembers.userId, users.id))
      .where(eq(users.authSubject, userId))
      .limit(1);
    return rows[0]?.sellerAccountId;
  }
}
