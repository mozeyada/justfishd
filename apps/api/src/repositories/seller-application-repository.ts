import { and, eq } from 'drizzle-orm';

import type { SellerStatus } from '@justfishd/domain';

import type { Db } from '../db/client.js';
import { sellerAccounts, sellerMembers, users } from '../db/schema.js';

export type SellerApplicationRow = typeof sellerAccounts.$inferSelect;

export type SellerApplicationFields = {
  abn: string;
  legalName: string;
  displayName: string;
  tradingName: string | null;
  boatName: string | null;
  port: string | null;
  primaryMethod: 'line' | 'net' | 'other';
  bio: string | null;
};

export type SellerApplicationCreateResult =
  { status: 'created'; row: SellerApplicationRow } | { status: 'abn_taken' };

export type SellerApplicationUpdateResult =
  { status: 'updated'; row: SellerApplicationRow } | { status: 'abn_taken' } | { status: 'lost' };

export type SellerApplicationSubmitResult =
  { status: 'submitted'; row: SellerApplicationRow } | { status: 'lost' };

export interface SellerApplicationRepositoryPort {
  createApplication(input: {
    actor: { userId: string; email: string };
    application: SellerApplicationFields;
  }): Promise<SellerApplicationCreateResult>;
  getOwnByUser(userId: string): Promise<SellerApplicationRow | undefined>;
  updateApplication(
    id: string,
    expectedStatus: SellerStatus,
    input: SellerApplicationFields,
  ): Promise<SellerApplicationUpdateResult>;
  submitApplication(
    id: string,
    expectedStatus: SellerStatus,
  ): Promise<SellerApplicationSubmitResult>;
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

// Seller sign-up persistence (A-08). Creation is one transaction: the users
// row (auth_subject) must exist for membership joins, then the draft account
// and its membership row. ABN uniqueness is database-enforced; the 23505
// maps to a typed 409 in the service. Edits and submission pin the expected
// status in the WHERE clause, so a concurrent review wins instead of being
// overwritten (A-06).
export class SellerApplicationRepository implements SellerApplicationRepositoryPort {
  constructor(private readonly db: Db) {}

  async createApplication(input: {
    actor: { userId: string; email: string };
    application: SellerApplicationFields;
  }): Promise<SellerApplicationCreateResult> {
    const { actor, application } = input;
    try {
      const row = await this.db.transaction(async (tx) => {
        const userId = await this.ensureUser(
          tx,
          actor.userId,
          actor.email,
          application.displayName,
        );
        const accountRows = await tx.insert(sellerAccounts).values(application).returning();
        const account = accountRows[0];
        if (account === undefined) {
          throw new Error('expected inserted seller account row');
        }
        await tx.insert(sellerMembers).values({ userId, sellerAccountId: account.id });
        return account;
      });
      return { status: 'created', row };
    } catch (error) {
      if (isUniqueViolation(error)) {
        return { status: 'abn_taken' };
      }
      throw error;
    }
  }

  async getOwnByUser(userId: string): Promise<SellerApplicationRow | undefined> {
    const rows = await this.db
      .select({
        id: sellerAccounts.id,
        abn: sellerAccounts.abn,
        legalName: sellerAccounts.legalName,
        tradingName: sellerAccounts.tradingName,
        displayName: sellerAccounts.displayName,
        boatName: sellerAccounts.boatName,
        port: sellerAccounts.port,
        primaryMethod: sellerAccounts.primaryMethod,
        bio: sellerAccounts.bio,
        status: sellerAccounts.status,
        stripeAccountId: sellerAccounts.stripeAccountId,
        payoutEnabled: sellerAccounts.payoutEnabled,
        approvedAt: sellerAccounts.approvedAt,
        approvedBy: sellerAccounts.approvedBy,
        cancelCutoffHours: sellerAccounts.cancelCutoffHours,
        cancelPenaltyCents: sellerAccounts.cancelPenaltyCents,
        createdAt: sellerAccounts.createdAt,
        updatedAt: sellerAccounts.updatedAt,
      })
      .from(sellerMembers)
      .innerJoin(sellerAccounts, eq(sellerMembers.sellerAccountId, sellerAccounts.id))
      .innerJoin(users, eq(sellerMembers.userId, users.id))
      .where(eq(users.authSubject, userId))
      .limit(1);
    return rows[0];
  }

  async updateApplication(
    id: string,
    expectedStatus: SellerStatus,
    input: SellerApplicationFields,
  ): Promise<SellerApplicationUpdateResult> {
    try {
      const rows = await this.db
        .update(sellerAccounts)
        .set({ ...input, updatedAt: new Date() })
        .where(and(eq(sellerAccounts.id, id), eq(sellerAccounts.status, expectedStatus)))
        .returning();
      const row = rows[0];
      if (row === undefined) {
        return { status: 'lost' };
      }
      return { status: 'updated', row };
    } catch (error) {
      if (isUniqueViolation(error)) {
        return { status: 'abn_taken' };
      }
      throw error;
    }
  }

  async submitApplication(
    id: string,
    expectedStatus: SellerStatus,
  ): Promise<SellerApplicationSubmitResult> {
    const rows = await this.db
      .update(sellerAccounts)
      .set({ status: 'pending', updatedAt: new Date() })
      .where(and(eq(sellerAccounts.id, id), eq(sellerAccounts.status, expectedStatus)))
      .returning();
    const row = rows[0];
    if (row === undefined) {
      return { status: 'lost' };
    }
    return { status: 'submitted', row };
  }

  // Idempotent insert; a pre-existing row (concurrent create) wins untouched.
  private async ensureUser(
    db: Db,
    authSubject: string,
    email: string,
    displayName: string,
  ): Promise<string> {
    const inserted = await db
      .insert(users)
      .values({ authSubject, email, displayName })
      .onConflictDoNothing()
      .returning();
    const existing = inserted[0];
    if (existing !== undefined) {
      return existing.id;
    }
    const rows = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.authSubject, authSubject))
      .limit(1);
    const found = rows[0];
    if (found === undefined) {
      throw new Error('expected users row after conflict-free insert');
    }
    return found.id;
  }
}
