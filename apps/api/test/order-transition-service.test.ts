import { describe, expect, it } from 'vitest';

import { AppError } from '@justfishd/contracts';

import { FakeAuditWriter } from '../src/adapters/fake-audit-writer.js';
import type { AuditWriterPort } from '../src/ports/audit-writer.js';
import type {
  OrderEventRow,
  OrderRepositoryPort,
  OrderRow,
  OrderTransitionInput,
  OrderTransitionResult,
} from '../src/repositories/order-repository.js';
import {
  OrderTransitionService,
  type OrderTransitionRequest,
} from '../src/services/order-transition-service.js';

const ORDER_ID = '11111111-1111-4111-8111-111111111111';

const founder = { id: 'fake_user_zee', email: 'zee@example.com', role: 'founder' as const };
const buyer = { id: 'fake_buyer_alice', email: 'alice@example.com', role: 'buyer' as const };
const seller = { id: 'fake_user_sam', email: 'sam@example.com', role: 'seller' as const };

function orderRow(overrides: Partial<OrderRow> = {}): OrderRow {
  return {
    id: ORDER_ID,
    buyerUserId: '22222222-2222-4222-8222-222222222222',
    listingId: '33333333-3333-4333-8333-333333333333',
    sellerAccountId: '44444444-4444-4444-8444-444444444444',
    grams: 500,
    itemTotalCents: 2250n,
    commissionCents: 225n,
    totalCents: 2250n,
    deliveryMethod: 'pickup',
    deliveryFeeCents: 0n,
    deliveryAddress: null,
    status: 'paid',
    cancelCutoffHours: 24,
    cancelPenaltyCents: 1000n,
    reservationExpiresAt: new Date('2026-12-06T10:10:00.000Z'),
    cancelledAt: null,
    cancelledBy: null,
    cancelReason: null,
    noShowAt: null,
    noShowReason: null,
    handoverAcceptedAt: null,
    collectedAt: null,
    collectedBy: null,
    issueWindowEnd: null,
    onHold: false,
    holdReason: null,
    refundedCents: null,
    idempotencyKey: 'key-1',
    createdAt: new Date('2026-12-06T10:00:00.000Z'),
    updatedAt: new Date('2026-12-06T10:00:00.000Z'),
    ...overrides,
  };
}

function eventRow(overrides: Partial<OrderEventRow> = {}): OrderEventRow {
  return {
    id: '55555555-5555-4555-8555-555555555555',
    orderId: ORDER_ID,
    kind: 'status_changed',
    fromStatus: 'paid',
    toStatus: 'refunded',
    actorUserId: null,
    actorEmail: null,
    actorRole: null,
    pickupPointId: null,
    reason: null,
    statement: null,
    photoKey: null,
    penaltyCents: null,
    occurredAt: new Date('2026-12-06T10:15:00.000Z'),
    createdAt: new Date('2026-12-06T10:15:00.000Z'),
    ...overrides,
  };
}

interface MemoryRepo extends OrderRepositoryPort {
  transitionCalls: OrderTransitionInput[];
  results: OrderTransitionResult[];
}

function memoryRepo(results: OrderTransitionResult[]): MemoryRepo {
  return {
    transitionCalls: [],
    results: [...results],
    getOrderableListing() {
      return Promise.resolve(undefined);
    },
    getActivePlatformSettings() {
      return Promise.resolve(undefined);
    },
    findByIdempotency() {
      return Promise.resolve(undefined);
    },
    create() {
      return Promise.resolve({ status: 'unavailable' });
    },
    getOrderForBuyer() {
      return Promise.resolve(undefined);
    },
    listForBuyer() {
      return Promise.resolve({ orders: [], hasMore: false });
    },
    expireExpiredReservations() {
      return Promise.resolve(0);
    },
    transitionOrderStatus(input) {
      this.transitionCalls.push(input);
      const next = this.results.shift();
      if (next === undefined) {
        throw new Error('no queued transition result');
      }
      return Promise.resolve(next);
    },
    getOrderById() {
      return Promise.resolve(undefined);
    },
    reReserveAndMarkPaid() {
      return Promise.resolve({ status: 'conflict' });
    },
    expireReservation() {
      return Promise.resolve({ status: 'no_op' as const });
    },
  };
}

function build(
  results: OrderTransitionResult[],
  audit: AuditWriterPort = new FakeAuditWriter(),
): { service: OrderTransitionService; repository: MemoryRepo; audit: FakeAuditWriter } {
  const repository = memoryRepo(results);
  return {
    service: new OrderTransitionService(repository, audit),
    repository,
    audit: audit as FakeAuditWriter,
  };
}

function request(overrides: Partial<OrderTransitionRequest> = {}): OrderTransitionRequest {
  return {
    orderId: ORDER_ID,
    from: 'paid',
    to: 'refunded',
    kind: 'status_changed',
    actor: founder,
    ...overrides,
  };
}

function errorOf(promise: Promise<unknown>): Promise<AppError> {
  return promise.then(
    () => {
      throw new Error('expected rejection');
    },
    (error: unknown) => {
      expect(error).toBeInstanceOf(AppError);
      return error as AppError;
    },
  );
}

const transitioned: OrderTransitionResult = {
  status: 'transitioned',
  order: orderRow({ status: 'refunded' }),
  event: eventRow(),
};

describe('OrderTransitionService', () => {
  it('transitions a founder refund and audits it before the write', async () => {
    const { service, repository, audit } = build([transitioned]);

    const outcome = await service.transition(
      request(),
      'req-1',
      '1.2.3.4',
      'POST /v1/admin/orders/refund',
    );

    expect(outcome).toEqual({
      orderId: ORDER_ID,
      from: 'paid',
      to: 'refunded',
      occurredAt: '2026-12-06T10:15:00.000Z',
    });
    expect(repository.transitionCalls).toHaveLength(1);
    expect(repository.transitionCalls[0]).toMatchObject({
      orderId: ORDER_ID,
      from: 'paid',
      to: 'refunded',
      kind: 'status_changed',
      actor: { id: 'fake_user_zee', email: 'zee@example.com', role: 'founder' },
    });

    expect(audit.entries).toHaveLength(1);
    expect(audit.entries[0]).toMatchObject({
      actorId: 'fake_user_zee',
      role: 'founder',
      action: 'order_status_changed',
      entityType: 'order',
      entityId: ORDER_ID,
      before: { status: 'paid' },
      after: { status: 'refunded', kind: 'status_changed', reason: null, penaltyCents: null },
    });
  });

  it('records buyer and seller transitions in order_events without audit_log entries', async () => {
    const sellerCancellation: OrderTransitionResult = {
      status: 'transitioned',
      order: orderRow({ status: 'cancelled' }),
      event: eventRow({ kind: 'cancelled', fromStatus: 'paid', toStatus: 'cancelled' }),
    };
    const { service, repository, audit } = build([sellerCancellation]);

    const outcome = await service.transition(
      request({
        actor: seller,
        to: 'cancelled',
        kind: 'cancelled',
        reason: 'No show at the wharf',
        penaltyCents: 1000n,
      }),
      'req-2',
      '1.2.3.4',
      'POST /v1/seller/orders/cancel',
    );

    expect(outcome.to).toBe('cancelled');
    expect(repository.transitionCalls[0]).toMatchObject({
      kind: 'cancelled',
      reason: 'No show at the wharf',
      penaltyCents: 1000n,
      actor: { id: 'fake_user_sam', email: 'sam@example.com', role: 'seller' },
    });
    expect(audit.entries).toHaveLength(0);
  });

  it('records system transitions without an actor and without audit entries', async () => {
    const systemPayment: OrderTransitionResult = {
      status: 'transitioned',
      order: orderRow({ status: 'paid' }),
      event: eventRow({ fromStatus: 'payment_pending', toStatus: 'paid' }),
    };
    const { service, repository, audit } = build([systemPayment]);

    const outcome = await service.transition(
      request({ actor: undefined, from: 'payment_pending', to: 'paid' }),
      'req-2b',
      '1.2.3.4',
      'POST /v1/webhooks/payments',
    );

    expect(outcome.to).toBe('paid');
    expect(repository.transitionCalls[0]?.actor).toBeUndefined();
    expect(audit.entries).toHaveLength(0);
  });

  it('passes handover details (pickup point and occurredAt) through to the repository', async () => {
    const handover: OrderTransitionResult = {
      status: 'transitioned',
      order: orderRow({ status: 'transfer_pending' }),
      event: eventRow({
        kind: 'handover',
        fromStatus: 'collected',
        toStatus: 'transfer_pending',
        pickupPointId: '66666666-6666-4666-8666-666666666666',
        occurredAt: new Date('2026-12-06T11:00:00.000Z'),
      }),
    };
    const { service, repository, audit } = build([handover]);

    const occurredAt = new Date('2026-12-06T11:00:00.000Z');
    const outcome = await service.transition(
      request({
        actor: buyer,
        from: 'collected',
        to: 'transfer_pending',
        kind: 'handover',
        pickupPointId: '66666666-6666-4666-8666-666666666666',
        occurredAt,
      }),
      'req-3',
      '1.2.3.4',
      'POST /v1/orders/handover',
    );

    expect(outcome.occurredAt).toBe('2026-12-06T11:00:00.000Z');
    expect(repository.transitionCalls[0]?.pickupPointId).toBe(
      '66666666-6666-4666-8666-666666666666',
    );
    expect(repository.transitionCalls[0]?.occurredAt).toBe(occurredAt);
    expect(audit.entries).toHaveLength(0);
  });

  it('rejects a forbidden founder transition with an audited attempt and no write', async () => {
    const { service, repository, audit } = build([]);

    const error = await errorOf(
      service.transition(
        request({ from: 'paid', to: 'transferred' }),
        'req-4',
        '1.2.3.4',
        'POST /v1/admin/orders/refund',
      ),
    );

    expect(error.code).toBe('INVALID_ORDER_STATUS_TRANSITION');
    expect(error.statusCode).toBe(400);
    expect(repository.transitionCalls).toHaveLength(0);
    expect(audit.entries).toHaveLength(1);
    expect(audit.entries[0]).toMatchObject({
      action: 'order_status_changed',
      before: { status: 'paid' },
      after: null,
    });
  });

  it('rejects a forbidden buyer transition without touching audit_log', async () => {
    const { service, repository, audit } = build([]);

    const error = await errorOf(
      service.transition(
        request({ actor: buyer, from: 'expired', to: 'cancelled' }),
        'req-5',
        '1.2.3.4',
        'POST /v1/orders/cancel',
      ),
    );

    expect(error.code).toBe('INVALID_ORDER_STATUS_TRANSITION');
    expect(repository.transitionCalls).toHaveLength(0);
    expect(audit.entries).toHaveLength(0);
  });

  it('turns a lost race into a typed conflict with a corrective founder audit', async () => {
    const { service, repository, audit } = build([{ status: 'conflict' }]);

    const error = await errorOf(
      service.transition(request(), 'req-6', '1.2.3.4', 'POST /v1/admin/orders/refund'),
    );

    expect(error.code).toBe('INVALID_ORDER_STATUS_TRANSITION');
    expect(error.message).toContain('expected paid');
    expect(repository.transitionCalls).toHaveLength(1);
    expect(audit.entries).toHaveLength(2);
    expect(audit.entries[0]?.after).not.toBeNull();
    expect(audit.entries[1]).toMatchObject({ before: null, after: null });
  });

  it('reports a lost buyer race as a conflict without audit entries', async () => {
    const { service, repository, audit } = build([{ status: 'conflict' }]);

    const error = await errorOf(
      service.transition(
        request({ actor: buyer, to: 'ready' }),
        'req-7',
        '1.2.3.4',
        'POST /v1/orders/mark-ready',
      ),
    );

    expect(error.code).toBe('INVALID_ORDER_STATUS_TRANSITION');
    expect(repository.transitionCalls).toHaveLength(1);
    expect(audit.entries).toHaveLength(0);
  });

  it('fails closed when the founder audit cannot be written', async () => {
    const failingAudit: AuditWriterPort = {
      write() {
        return Promise.reject(new Error('audit store down'));
      },
    };
    const { service, repository } = build([transitioned], failingAudit);

    await expect(
      service.transition(request(), 'req-8', '1.2.3.4', 'POST /v1/admin/orders/refund'),
    ).rejects.toThrow('audit store down');
    expect(repository.transitionCalls).toHaveLength(0);
  });
});
