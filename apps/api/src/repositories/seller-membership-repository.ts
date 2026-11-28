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
}
