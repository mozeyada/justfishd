import { describe, expect, it } from 'vitest';

import { FakePaymentProvider } from '../src/adapters/fake-payment-provider.js';
import type {
  PaymentCreateInput,
  PaymentRow,
  PaymentsRepositoryPort,
} from '../src/repositories/payments-repository.js';
import type { NormalizedPaymentEvent } from '../src/ports/payment-provider.js';

const NOW = new Date('2026-12-06T00:00:00.000Z');

function paymentRow(overrides: Partial<PaymentRow> = {}): PaymentRow {
  return {
    id: 'payment-1',
    orderId: 'order-1',
    provider: 'fake',
    providerIntentId: 'fake_intent_1',
    amountCents: 1375n,
    currency: 'aud',
    method: 'card',
    status: 'pending',
    failureCode: null,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

class MemoryPaymentsRepository implements PaymentsRepositoryPort {
  readonly rows: PaymentRow[] = [];
  readonly created: PaymentCreateInput[] = [];
  readonly marked: Array<{ providerIntentId: string; target: string }> = [];

  create(input: PaymentCreateInput) {
    this.created.push(input);
    const existingIntent = this.rows.find((row) => row.providerIntentId === input.providerIntentId);
    const existingPending = this.rows.find(
      (row) => row.orderId === input.orderId && row.status === 'pending',
    );
    const existing = existingIntent ?? existingPending;
    if (existing !== undefined) {
      return Promise.resolve({ status: 'intent_exists', row: existing } as const);
    }
    const row = paymentRow({
      id: `payment-${this.rows.length + 1}`,
      orderId: input.orderId,
      providerIntentId: input.providerIntentId,
      amountCents: input.amountCents,
      currency: input.currency,
      method: input.method,
    });
    this.rows.push(row);
    return Promise.resolve({ status: 'created', row } as const);
  }

  findForOrder(orderId: string) {
    return Promise.resolve(this.rows.filter((row) => row.orderId === orderId));
  }

  findPendingForOrder(orderId: string) {
    return Promise.resolve(
      this.rows.find((row) => row.orderId === orderId && row.status === 'pending'),
    );
  }

  findByProviderIntent(providerIntentId: string) {
    return Promise.resolve(this.rows.find((row) => row.providerIntentId === providerIntentId));
  }

  private markPending(providerIntentId: string, target: string, failureCode: string | null) {
    this.marked.push({ providerIntentId, target });
    const row = this.rows.find(
      (candidate) =>
        candidate.providerIntentId === providerIntentId && candidate.status === 'pending',
    );
    if (row === undefined) {
      return Promise.resolve({ status: 'conflict' } as const);
    }
    row.status = target as PaymentRow['status'];
    row.failureCode = failureCode;
    return Promise.resolve({ status: 'updated', row } as const);
  }

  markSucceeded(providerIntentId: string) {
    return this.markPending(providerIntentId, 'succeeded', null);
  }

  markFailed(providerIntentId: string, failureCode: string) {
    return this.markPending(providerIntentId, 'failed', failureCode);
  }

  markCancelled(providerIntentId: string) {
    return this.markPending(providerIntentId, 'cancelled', null);
  }

  markRequiresReview(providerIntentId: string, failureCode: string) {
    return this.markPending(providerIntentId, 'requires_review', failureCode);
  }
}

describe('FakePaymentProvider', () => {
  it('derives a fake_ intent id deterministically from the idempotency key', async () => {
    const repo = new MemoryPaymentsRepository();
    const provider = new FakePaymentProvider(repo, () => NOW);
    const draft = {
      orderId: 'order-1',
      amountCents: 1375n,
      currency: 'aud',
      method: 'card' as const,
      idempotencyKey: 'checkout:order-1:key-1',
    };
    const first = await provider.createPaymentIntent(draft);
    const second = await provider.createPaymentIntent(draft);
    expect(first.providerIntentId).toMatch(/^fake_[0-9a-f]{32}$/);
    expect(second.providerIntentId).toBe(first.providerIntentId);
    expect(repo.rows).toHaveLength(1);
  });

  it('returns the existing pending intent when a concurrent checkout won the slot', async () => {
    const repo = new MemoryPaymentsRepository();
    repo.rows.push(paymentRow({ providerIntentId: 'fake_winner' }));
    const provider = new FakePaymentProvider(repo, () => NOW);
    const result = await provider.createPaymentIntent({
      orderId: 'order-1',
      amountCents: 1375n,
      currency: 'aud',
      method: 'card',
      idempotencyKey: 'checkout:order-1:other-key',
    });
    expect(result.providerIntentId).toBe('fake_winner');
    expect(repo.rows).toHaveLength(1);
  });

  it('emits a normalized succeeded event to registered listeners', async () => {
    const repo = new MemoryPaymentsRepository();
    repo.rows.push(paymentRow());
    const provider = new FakePaymentProvider(repo, () => NOW);
    const events: NormalizedPaymentEvent[] = [];
    provider.onEvent((event) => {
      events.push(event);
    });
    const result = await provider.simulatePayment('fake_intent_1', 'succeeded');
    expect(result).toEqual({ status: 'simulated' });
    expect(events).toHaveLength(1);
    expect(events[0]).toEqual({
      type: 'payment_intent.succeeded',
      providerIntentId: 'fake_intent_1',
      orderId: 'order-1',
      amountCents: 1375n,
      currency: 'aud',
      occurredAt: NOW,
    });
  });

  it('emits a failed event with a failure code', async () => {
    const repo = new MemoryPaymentsRepository();
    repo.rows.push(paymentRow());
    const provider = new FakePaymentProvider(repo, () => NOW);
    const events: NormalizedPaymentEvent[] = [];
    provider.onEvent((event) => {
      events.push(event);
    });
    await provider.simulatePayment('fake_intent_1', 'failed');
    expect(events[0]?.type).toBe('payment_intent.failed');
    expect(events[0]?.failureCode).toBe('simulated_failure');
  });

  it('refuses to simulate a non-pending or unknown intent', async () => {
    const repo = new MemoryPaymentsRepository();
    repo.rows.push(paymentRow({ status: 'succeeded' }));
    const provider = new FakePaymentProvider(repo, () => NOW);
    const events: NormalizedPaymentEvent[] = [];
    provider.onEvent((event) => {
      events.push(event);
    });
    expect(await provider.simulatePayment('fake_intent_1', 'succeeded')).toEqual({
      status: 'not_pending',
    });
    expect(await provider.simulatePayment('fake_missing', 'succeeded')).toEqual({
      status: 'not_pending',
    });
    expect(events).toHaveLength(0);
  });

  it('propagates listener errors instead of swallowing them', async () => {
    const repo = new MemoryPaymentsRepository();
    repo.rows.push(paymentRow());
    const provider = new FakePaymentProvider(repo, () => NOW);
    provider.onEvent(() => {
      throw new Error('audit store down');
    });
    await expect(provider.simulatePayment('fake_intent_1', 'succeeded')).rejects.toThrow(
      'audit store down',
    );
  });

  it('exposes payment state from the repository row', async () => {
    const repo = new MemoryPaymentsRepository();
    repo.rows.push(paymentRow({ status: 'failed', failureCode: 'simulated_failure' }));
    const provider = new FakePaymentProvider(repo, () => NOW);
    const state = await provider.getPaymentState('fake_intent_1');
    expect(state).toEqual({
      providerIntentId: 'fake_intent_1',
      orderId: 'order-1',
      amountCents: 1375n,
      currency: 'aud',
      method: 'card',
      status: 'failed',
      failureCode: 'simulated_failure',
    });
    expect(await provider.getPaymentState('fake_missing')).toBeUndefined();
  });
});
