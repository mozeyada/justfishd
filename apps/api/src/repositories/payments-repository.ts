import type { PaymentMethod, PaymentProvider, PaymentStatus } from '@justfishd/domain';
import { and, asc, eq } from 'drizzle-orm';

import type { Db } from '../db/client.js';
import { payments } from '../db/schema.js';

export type PaymentRow = typeof payments.$inferSelect;

export interface PaymentCreateInput {
  orderId: string;
  provider: PaymentProvider;
  providerIntentId: string;
  amountCents: bigint;
  currency: string;
  method: PaymentMethod | null;
  now: Date;
}

export type PaymentCreateResult =
  { status: 'created'; row: PaymentRow } | { status: 'intent_exists'; row: PaymentRow };

export type PaymentMarkResult = { status: 'updated'; row: PaymentRow } | { status: 'conflict' };

export interface PaymentsRepositoryPort {
  create(input: PaymentCreateInput): Promise<PaymentCreateResult>;
  findForOrder(orderId: string): Promise<PaymentRow[]>;
  findPendingForOrder(orderId: string): Promise<PaymentRow | undefined>;
  findByProviderIntent(providerIntentId: string): Promise<PaymentRow | undefined>;
  markSucceeded(providerIntentId: string, now: Date): Promise<PaymentMarkResult>;
  markFailed(providerIntentId: string, failureCode: string, now: Date): Promise<PaymentMarkResult>;
  markCancelled(providerIntentId: string, now: Date): Promise<PaymentMarkResult>;
  markRequiresReview(
    providerIntentId: string,
    failureCode: string,
    now: Date,
  ): Promise<PaymentMarkResult>;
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

// Payment persistence (§2.7): every status change is a conditional UPDATE
// pinned on status = 'pending', so retries and concurrent settlements lose
// the race instead of double-marking. The partial unique indexes make
// checkout replay return the same intent (one pending per order) and make
// the database the last line of defence for one succeeded payment per order.
export class PaymentsRepository implements PaymentsRepositoryPort {
  constructor(private readonly db: Db) {}

  async create(input: PaymentCreateInput): Promise<PaymentCreateResult> {
    try {
      const inserted = await this.db
        .insert(payments)
        .values({
          orderId: input.orderId,
          provider: input.provider,
          providerIntentId: input.providerIntentId,
          amountCents: input.amountCents,
          currency: input.currency,
          method: input.method,
          createdAt: input.now,
          updatedAt: input.now,
        })
        .returning();
      const row = inserted[0];
      if (row === undefined) {
        throw new Error('expected inserted payment row');
      }
      return { status: 'created', row };
    } catch (error) {
      if (isUniqueViolation(error)) {
        const byIntent = await this.findByProviderIntent(input.providerIntentId);
        if (byIntent !== undefined) {
          return { status: 'intent_exists', row: byIntent };
        }
        // A concurrent checkout won the one-pending-per-order slot first.
        const pending = await this.findPendingForOrder(input.orderId);
        if (pending !== undefined) {
          return { status: 'intent_exists', row: pending };
        }
      }
      throw error;
    }
  }

  async findForOrder(orderId: string): Promise<PaymentRow[]> {
    return this.db
      .select()
      .from(payments)
      .where(eq(payments.orderId, orderId))
      .orderBy(asc(payments.createdAt), asc(payments.id));
  }

  async findPendingForOrder(orderId: string): Promise<PaymentRow | undefined> {
    const rows = await this.db
      .select()
      .from(payments)
      .where(and(eq(payments.orderId, orderId), eq(payments.status, 'pending')))
      .limit(1);
    return rows[0];
  }

  async findByProviderIntent(providerIntentId: string): Promise<PaymentRow | undefined> {
    const rows = await this.db
      .select()
      .from(payments)
      .where(eq(payments.providerIntentId, providerIntentId))
      .limit(1);
    return rows[0];
  }

  async markSucceeded(providerIntentId: string, now: Date): Promise<PaymentMarkResult> {
    return this.mark(providerIntentId, 'succeeded', null, now);
  }

  async markFailed(
    providerIntentId: string,
    failureCode: string,
    now: Date,
  ): Promise<PaymentMarkResult> {
    return this.mark(providerIntentId, 'failed', failureCode, now);
  }

  async markCancelled(providerIntentId: string, now: Date): Promise<PaymentMarkResult> {
    return this.mark(providerIntentId, 'cancelled', null, now);
  }

  async markRequiresReview(
    providerIntentId: string,
    failureCode: string,
    now: Date,
  ): Promise<PaymentMarkResult> {
    return this.mark(providerIntentId, 'requires_review', failureCode, now);
  }

  private async mark(
    providerIntentId: string,
    target: PaymentStatus,
    failureCode: string | null,
    now: Date,
  ): Promise<PaymentMarkResult> {
    try {
      const updated = await this.db
        .update(payments)
        .set({ status: target, failureCode, updatedAt: now })
        .where(and(eq(payments.providerIntentId, providerIntentId), eq(payments.status, 'pending')))
        .returning();
      const row = updated[0];
      return row === undefined ? { status: 'conflict' } : { status: 'updated', row };
    } catch (error) {
      // The one-succeeded-per-order index rejects a second success for the
      // same order; the race loser reports conflict instead of violating it.
      if (isUniqueViolation(error)) {
        return { status: 'conflict' };
      }
      throw error;
    }
  }
}
