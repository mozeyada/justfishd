import { describe, expect, it } from 'vitest';

import { AppError } from '@justfishd/contracts';

import type {
  NormalizedPaymentEvent,
  PaymentEventListener,
  PaymentIntentDraft,
  PaymentProviderPort,
  PaymentState,
} from '../src/ports/payment-provider.js';
import type {
  OrderDisplayRow,
  OrderEventRow,
  OrderRepositoryPort,
  OrderRow,
  OrderTransitionInput,
  OrderTransitionResult,
  ReReserveResult,
} from '../src/repositories/order-repository.js';
import type {
  PaymentCreateInput,
  PaymentRow,
  PaymentsRepositoryPort,
} from '../src/repositories/payments-repository.js';
import { PaymentService } from '../src/services/payment-service.js';
import type { PaymentActor } from '../src/services/payment-service.js';

const ORDER_ID = '22222222-2222-4222-8222-222222222222';
const INTENT_ID = 'fake_ab12cd34';
const NOW = new Date('2026-12-06T10:05:00.000Z');

const actor: PaymentActor = { userId: 'buyer-subject', email: 'buyer@example.com', role: 'buyer' };

function orderRow(overrides: Partial<OrderRow> = {}): OrderRow {
  return {
    id: ORDER_ID,
    buyerUserId: '55555555-5555-4555-8555-555555555555',
    listingId: '33333333-3333-4333-8333-333333333333',
    sellerAccountId: '44444444-4444-4444-8444-444444444444',
    status: 'payment_pending',
    grams: 500,
    itemTotalCents: 2250n,
    commissionCents: 225n,
    totalCents: 2250n,
    deliveryMethod: 'pickup',
    deliveryFeeCents: 0n,
    deliveryAddress: null,
    reservationExpiresAt: new Date('2026-12-06T10:10:00.000Z'),
    cancelCutoffHours: 24,
    cancelPenaltyCents: 1000n,
    cancelReason: null,
    cancelledAt: null,
    cancelledBy: null,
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

function displayRow(overrides: Partial<OrderRow> = {}): OrderDisplayRow {
  return {
    order: orderRow(overrides),
    displaySpeciesName: 'Snapper',
    displaySellerName: 'IT Fisher',
    displayPickupPointName: 'Manly',
    displayPickupPointAddress: '1 Wyvernleigh Cl, Manly QLD 4179',
    pickupWindowStart: new Date('2026-12-07T02:00:00.000Z'),
    pickupWindowEnd: new Date('2026-12-07T04:00:00.000Z'),
  };
}

function eventRow(overrides: Partial<OrderEventRow> = {}): OrderEventRow {
  return {
    id: '66666666-6666-4666-8666-666666666666',
    orderId: ORDER_ID,
    kind: 'status_changed',
    fromStatus: 'expired',
    toStatus: 'paid',
    actorUserId: null,
    actorEmail: null,
    actorRole: null,
    pickupPointId: null,
    reason: null,
    statement: null,
    photoKey: null,
    penaltyCents: null,
    occurredAt: NOW,
    createdAt: NOW,
    ...overrides,
  };
}

function paymentRow(overrides: Partial<PaymentRow> = {}): PaymentRow {
  return {
    id: 'payment-1',
    orderId: ORDER_ID,
    provider: 'fake',
    providerIntentId: INTENT_ID,
    amountCents: 2250n,
    currency: 'aud',
    method: null,
    status: 'pending',
    failureCode: null,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

function event(overrides: Partial<NormalizedPaymentEvent> = {}): NormalizedPaymentEvent {
  return {
    type: 'payment_intent.succeeded',
    providerIntentId: INTENT_ID,
    orderId: ORDER_ID,
    amountCents: 2250n,
    currency: 'aud',
    occurredAt: NOW,
    ...overrides,
  };
}

class MemoryPayments implements PaymentsRepositoryPort {
  readonly rows: PaymentRow[] = [];
  readonly created: PaymentCreateInput[] = [];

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

  private markPending(
    providerIntentId: string,
    target: PaymentRow['status'],
    failureCode: string | null,
  ) {
    const row = this.rows.find(
      (candidate) =>
        candidate.providerIntentId === providerIntentId && candidate.status === 'pending',
    );
    if (row === undefined) {
      return Promise.resolve({ status: 'conflict' } as const);
    }
    row.status = target;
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

class MemoryOrders implements OrderRepositoryPort {
  display?: OrderDisplayRow;
  rows: OrderRow[] = [];
  // When non-empty, getOrderById shifts from here instead of reading rows, so
  // tests can model the status changing between two reads in one call.
  lookupQueue: OrderRow[] = [];
  transitionQueue: OrderTransitionResult[] = [];
  reReserveQueue: ReReserveResult[] = [];
  readonly transitionCalls: OrderTransitionInput[] = [];
  readonly reReserveCalls: Array<{ orderId: string; occurredAt: Date }> = [];

  getOrderForBuyer() {
    return Promise.resolve(this.display);
  }

  getOrderById(orderId: string) {
    const queued = this.lookupQueue.shift();
    if (queued !== undefined) {
      return Promise.resolve(queued);
    }
    return Promise.resolve(this.rows.find((row) => row.id === orderId));
  }

  transitionOrderStatus(input: OrderTransitionInput) {
    this.transitionCalls.push(input);
    const next = this.transitionQueue.shift();
    if (next === undefined) {
      throw new Error('no queued transition result');
    }
    return Promise.resolve(next);
  }

  reReserveAndMarkPaid(input: { orderId: string; occurredAt: Date; now: Date }) {
    this.reReserveCalls.push(input);
    const next = this.reReserveQueue.shift();
    if (next === undefined) {
      throw new Error('no queued re-reserve result');
    }
    return Promise.resolve(next);
  }

  getOrderableListing() {
    return Promise.resolve(undefined);
  }

  getActivePlatformSettings() {
    return Promise.resolve(undefined);
  }

  findByIdempotency() {
    return Promise.resolve(undefined);
  }

  create() {
    return Promise.resolve({ status: 'unavailable' } as const);
  }

  listForBuyer() {
    return Promise.resolve({ orders: [], hasMore: false });
  }

  expireExpiredReservations() {
    return Promise.resolve(0);
  }

  expireReservation() {
    return Promise.resolve({ status: 'no_op' } as const);
  }
}

class StubProvider implements PaymentProviderPort {
  readonly simulateCalls: Array<{ providerIntentId: string; outcome: 'succeeded' | 'failed' }> = [];
  intentIdOverride?: string;
  simulateResultOverride?: { status: 'not_pending' };
  private listener?: PaymentEventListener;

  constructor(private readonly payments: MemoryPayments) {}

  async createPaymentIntent(draft: PaymentIntentDraft) {
    if (this.intentIdOverride !== undefined) {
      return { providerIntentId: this.intentIdOverride };
    }
    const providerIntentId = `stub_${draft.idempotencyKey}`;
    await this.payments.create({
      orderId: draft.orderId,
      provider: 'fake',
      providerIntentId,
      amountCents: draft.amountCents,
      currency: draft.currency,
      method: draft.method,
      now: NOW,
    });
    return { providerIntentId };
  }

  async simulatePayment(providerIntentId: string, outcome: 'succeeded' | 'failed') {
    this.simulateCalls.push({ providerIntentId, outcome });
    if (this.simulateResultOverride !== undefined) {
      return this.simulateResultOverride;
    }
    const row = await this.payments.findByProviderIntent(providerIntentId);
    if (row === undefined || row.status !== 'pending') {
      return { status: 'not_pending' } as const;
    }
    return { status: 'simulated' } as const;
  }

  async getPaymentState(providerIntentId: string): Promise<PaymentState | undefined> {
    const row = await this.payments.findByProviderIntent(providerIntentId);
    if (row === undefined) {
      return undefined;
    }
    return {
      providerIntentId: row.providerIntentId,
      orderId: row.orderId,
      amountCents: row.amountCents,
      currency: row.currency,
      method: row.method,
      status: row.status,
      failureCode: row.failureCode,
    };
  }

  onEvent(listener: PaymentEventListener): void {
    this.listener = listener;
  }
}

function build(options: {
  orders?: MemoryOrders;
  payments?: MemoryPayments;
  provider?: StubProvider;
}): {
  service: PaymentService;
  orders: MemoryOrders;
  payments: MemoryPayments;
  provider: StubProvider;
} {
  const orders = options.orders ?? new MemoryOrders();
  const payments = options.payments ?? new MemoryPayments();
  const provider = options.provider ?? new StubProvider(payments);
  return { service: new PaymentService(orders, payments, provider), orders, payments, provider };
}

function transitioned(order: OrderRow): OrderTransitionResult {
  return { status: 'transitioned', order, event: eventRow() };
}

async function errorOf(promise: Promise<unknown>): Promise<AppError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof AppError) {
      return error;
    }
    throw error;
  }
  throw new Error('expected rejection');
}

describe('PaymentService checkout', () => {
  it('creates a payment intent for the awaiting order and returns the summary', async () => {
    const orders = new MemoryOrders();
    orders.display = displayRow();
    const { service, payments } = build({ orders });

    const result = await service.checkout(actor, ORDER_ID, 'key-1');

    expect(result).toEqual({
      orderId: ORDER_ID,
      providerIntentId: `stub_checkout:${ORDER_ID}:key-1`,
      amountCents: 2250,
      currency: 'aud',
      method: null,
      status: 'pending',
    });
    expect(payments.rows).toHaveLength(1);
    expect(payments.created[0]).toMatchObject({
      orderId: ORDER_ID,
      provider: 'fake',
      amountCents: 2250n,
      currency: 'aud',
      method: null,
    });
  });

  it('replays the same checkout key to the same intent', async () => {
    const orders = new MemoryOrders();
    orders.display = displayRow();
    const { service, payments } = build({ orders });

    const first = await service.checkout(actor, ORDER_ID, 'key-1');
    const second = await service.checkout(actor, ORDER_ID, 'key-1');

    expect(second.providerIntentId).toBe(first.providerIntentId);
    expect(payments.rows).toHaveLength(1);
  });

  it('rejects checkout when the order is not awaiting payment', async () => {
    const orders = new MemoryOrders();
    orders.display = displayRow({ status: 'paid' });
    const { service } = build({ orders });

    const error = await errorOf(service.checkout(actor, ORDER_ID, 'key-1'));
    expect(error.code).toBe('ORDER_NOT_PAYABLE');
    expect(error.statusCode).toBe(409);
  });

  it('rejects checkout for an order the buyer cannot see', async () => {
    const { service } = build({});

    const error = await errorOf(service.checkout(actor, ORDER_ID, 'key-1'));
    expect(error.code).toBe('NOT_FOUND');
  });

  it('fails closed when the provider intent row is missing after creation', async () => {
    const orders = new MemoryOrders();
    orders.display = displayRow();
    const payments = new MemoryPayments();
    const provider = new StubProvider(payments);
    provider.intentIdOverride = 'stub_orphaned_intent';
    const { service } = build({ orders, payments, provider });

    const error = await errorOf(service.checkout(actor, ORDER_ID, 'key-1'));
    expect(error.code).toBe('INTERNAL');
    expect(payments.rows).toHaveLength(0);
  });
});

describe('PaymentService pay', () => {
  it('simulates the pending intent with the requested outcome', async () => {
    const orders = new MemoryOrders();
    orders.display = displayRow();
    const payments = new MemoryPayments();
    payments.rows.push(paymentRow());
    const { service, provider } = build({ orders, payments });

    await service.pay(actor, ORDER_ID, 'succeeded');
    await service.pay(actor, ORDER_ID, 'failed');

    expect(provider.simulateCalls).toEqual([
      { providerIntentId: INTENT_ID, outcome: 'succeeded' },
      { providerIntentId: INTENT_ID, outcome: 'failed' },
    ]);
  });

  it('rejects pay for an order the buyer cannot see', async () => {
    const { service } = build({});

    const error = await errorOf(service.pay(actor, ORDER_ID, 'succeeded'));
    expect(error.code).toBe('NOT_FOUND');
  });

  it('rejects pay when no pending payment exists', async () => {
    const orders = new MemoryOrders();
    orders.display = displayRow();
    const { service } = build({ orders });

    const error = await errorOf(service.pay(actor, ORDER_ID, 'succeeded'));
    expect(error.code).toBe('PAYMENT_NOT_FOUND');
    expect(error.statusCode).toBe(404);
  });

  it('rejects pay when the intent is no longer payable', async () => {
    const orders = new MemoryOrders();
    orders.display = displayRow();
    const payments = new MemoryPayments();
    payments.rows.push(paymentRow());
    const provider = new StubProvider(payments);
    provider.simulateResultOverride = { status: 'not_pending' };
    const { service } = build({ orders, payments, provider });

    const error = await errorOf(service.pay(actor, ORDER_ID, 'succeeded'));
    expect(error.code).toBe('ORDER_NOT_PAYABLE');
  });
});

describe('PaymentService handleEvent', () => {
  it('marks the payment succeeded and transitions the order to paid', async () => {
    const orders = new MemoryOrders();
    orders.rows.push(orderRow());
    orders.transitionQueue.push(transitioned(orderRow({ status: 'paid' })));
    const payments = new MemoryPayments();
    payments.rows.push(paymentRow());
    const { service } = build({ orders, payments });

    const result = await service.handleEvent(event());

    expect(result).toEqual({ status: 'paid' });
    expect(orders.transitionCalls[0]).toMatchObject({
      orderId: ORDER_ID,
      from: 'payment_pending',
      to: 'paid',
      kind: 'status_changed',
    });
    expect(orders.transitionCalls[0]?.actor).toBeUndefined();
    expect(payments.rows[0]?.status).toBe('succeeded');
  });

  it('marks the payment failed without touching the order', async () => {
    const orders = new MemoryOrders();
    const payments = new MemoryPayments();
    payments.rows.push(paymentRow());
    const { service } = build({ orders, payments });

    const result = await service.handleEvent(
      event({ type: 'payment_intent.failed', failureCode: 'declined' }),
    );

    expect(result).toEqual({ status: 'payment_failed' });
    expect(orders.transitionCalls).toHaveLength(0);
    expect(payments.rows[0]).toMatchObject({ status: 'failed', failureCode: 'declined' });
  });

  it('ignores events for unknown provider intents', async () => {
    const { service } = build({});

    expect(await service.handleEvent(event({ providerIntentId: 'fake_missing' }))).toEqual({
      status: 'ignored',
    });
  });

  it('reports already processed for a payment that is not pending', async () => {
    const payments = new MemoryPayments();
    payments.rows.push(paymentRow({ status: 'succeeded' }));
    const { service } = build({ payments });

    expect(await service.handleEvent(event())).toEqual({ status: 'already_processed' });
  });

  it('quarantines an amount mismatch and leaves the order alone', async () => {
    const orders = new MemoryOrders();
    orders.rows.push(orderRow());
    const payments = new MemoryPayments();
    payments.rows.push(paymentRow());
    const { service } = build({ orders, payments });

    const result = await service.handleEvent(event({ amountCents: 9999n }));

    expect(result).toEqual({ status: 'quarantined' });
    expect(orders.transitionCalls).toHaveLength(0);
    expect(payments.rows[0]).toMatchObject({
      status: 'requires_review',
      failureCode: 'EVENT_MISMATCH',
    });
  });

  it('quarantines a currency mismatch', async () => {
    const orders = new MemoryOrders();
    orders.rows.push(orderRow());
    const payments = new MemoryPayments();
    payments.rows.push(paymentRow());
    const { service } = build({ orders, payments });

    const result = await service.handleEvent(event({ currency: 'usd' }));

    expect(result).toEqual({ status: 'quarantined' });
    expect(payments.rows[0]?.failureCode).toBe('EVENT_MISMATCH');
  });

  it('quarantines an event whose order id does not match the payment', async () => {
    const orders = new MemoryOrders();
    orders.rows.push(orderRow());
    const payments = new MemoryPayments();
    payments.rows.push(paymentRow());
    const { service } = build({ orders, payments });

    const result = await service.handleEvent(
      event({ orderId: '99999999-9999-4999-8999-999999999999' }),
    );

    expect(result).toEqual({ status: 'quarantined' });
    expect(payments.rows[0]?.failureCode).toBe('EVENT_MISMATCH');
  });

  it('heals a crash: a paid order with a pending payment marks succeeded on redelivery', async () => {
    const orders = new MemoryOrders();
    orders.rows.push(orderRow({ status: 'paid' }));
    orders.transitionQueue.push({ status: 'conflict' });
    const payments = new MemoryPayments();
    payments.rows.push(paymentRow());
    const { service } = build({ orders, payments });

    const result = await service.handleEvent(event());

    expect(result).toEqual({ status: 'paid' });
    expect(payments.rows[0]?.status).toBe('succeeded');
  });

  it('re-reserves stock and marks paid for a late payment on an expired order', async () => {
    const orders = new MemoryOrders();
    orders.rows.push(orderRow({ status: 'expired' }));
    orders.transitionQueue.push({ status: 'conflict' });
    orders.reReserveQueue.push({
      status: 'paid',
      order: orderRow({ status: 'paid' }),
      event: eventRow(),
    });
    const payments = new MemoryPayments();
    payments.rows.push(paymentRow());
    const { service } = build({ orders, payments });

    const result = await service.handleEvent(event());

    expect(result).toEqual({ status: 'paid' });
    expect(orders.reReserveCalls[0]?.orderId).toBe(ORDER_ID);
    expect(payments.rows[0]?.status).toBe('succeeded');
  });

  it('marks refunded when the late payment cannot re-reserve the stock', async () => {
    const orders = new MemoryOrders();
    orders.rows.push(orderRow({ status: 'expired' }));
    orders.transitionQueue.push({ status: 'conflict' });
    orders.reReserveQueue.push({
      status: 'refunded',
      order: orderRow({ status: 'refunded' }),
      event: eventRow({ fromStatus: 'expired', toStatus: 'refunded' }),
    });
    const payments = new MemoryPayments();
    payments.rows.push(paymentRow());
    const { service } = build({ orders, payments });

    const result = await service.handleEvent(event());

    expect(result).toEqual({ status: 'refunded' });
    expect(payments.rows[0]?.status).toBe('succeeded');
  });

  it('heals a lost re-reserve race onto a concurrent refund', async () => {
    const orders = new MemoryOrders();
    orders.lookupQueue.push(
      orderRow({ status: 'expired' }),
      orderRow({ status: 'expired' }),
      orderRow({ status: 'refunded' }),
    );
    orders.transitionQueue.push({ status: 'conflict' });
    orders.reReserveQueue.push({ status: 'conflict' });
    const payments = new MemoryPayments();
    payments.rows.push(paymentRow());
    const { service } = build({ orders, payments });

    const result = await service.handleEvent(event());

    expect(result).toEqual({ status: 'refunded' });
    expect(payments.rows[0]?.status).toBe('succeeded');
  });

  it('quarantines a payment whose order moved to an unexpected status', async () => {
    const orders = new MemoryOrders();
    orders.rows.push(orderRow({ status: 'ready' }));
    orders.transitionQueue.push({ status: 'conflict' });
    const payments = new MemoryPayments();
    payments.rows.push(paymentRow());
    const { service } = build({ orders, payments });

    const result = await service.handleEvent(event());

    expect(result).toEqual({ status: 'quarantined' });
    expect(payments.rows[0]).toMatchObject({
      status: 'requires_review',
      failureCode: 'UNEXPECTED_ORDER_STATUS',
    });
  });
});
