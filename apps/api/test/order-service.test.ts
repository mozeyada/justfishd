import { describe, expect, it } from 'vitest';

import { AppError } from '@justfishd/contracts';

import { FakeAuditWriter } from '../src/adapters/fake-audit-writer.js';
import type { JobQueuePort } from '../src/ports/job-queue.js';
import type {
  OrderDisplayRow,
  OrderRepositoryPort,
  OrderRow,
} from '../src/repositories/order-repository.js';
import { OrderService } from '../src/services/order-service.js';
import type { OrderActor } from '../src/services/order-service.js';

const ORDER_ID = '22222222-2222-4222-8222-222222222222';
const LISTING_ID = '33333333-3333-4333-8333-333333333333';
const SELLER_ID = '44444444-4444-4444-8444-444444444444';
const BUYER = 'buyer-subject';

const actor: OrderActor = { userId: BUYER, email: 'buyer@example.com', role: 'buyer' };

function orderRow(overrides: Partial<OrderRow> = {}): OrderRow {
  return {
    id: ORDER_ID,
    buyerUserId: '55555555-5555-4555-8555-555555555555',
    listingId: LISTING_ID,
    sellerAccountId: SELLER_ID,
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

interface RepositoryState {
  orders: OrderRow[];
  createResults: Array<{ status: string }>;
  createInputs?: Array<{ orderId: string }>;
}

class FakeJobQueue implements JobQueuePort {
  scheduleCalls: Array<{ orderId: string; expiresAt: Date }> = [];
  scheduleError: Error | undefined = undefined;

  start(): Promise<void> {
    return Promise.resolve();
  }

  stop(): Promise<void> {
    return Promise.resolve();
  }

  scheduleExpireReservation(orderId: string, expiresAt: Date): Promise<void> {
    this.scheduleCalls.push({ orderId, expiresAt });
    if (this.scheduleError !== undefined) {
      return Promise.reject(this.scheduleError);
    }
    return Promise.resolve();
  }
}

function buildService(state: RepositoryState): {
  service: OrderService;
  audit: FakeAuditWriter;
  jobQueue: FakeJobQueue;
} {
  const audit = new FakeAuditWriter();
  const jobQueue = new FakeJobQueue();
  const repository: OrderRepositoryPort = {
    getOrderableListing: () =>
      Promise.resolve({
        listingId: LISTING_ID,
        sellerAccountId: SELLER_ID,
        sellerStatus: 'approved',
        status: 'published',
        availableGrams: 20_000,
        minGrams: 500,
        pricePerKgCents: 4500n,
        pickupWindowEnd: new Date(Date.now() + 2 * 60 * 60 * 1000),
        cancelCutoffHours: 24,
        cancelPenaltyCents: 1000n,
      }),
    getActivePlatformSettings: () =>
      Promise.resolve({
        commissionBps: 1000,
        buyerFeeCents: 0n,
        reservationMinutes: 10,
        killSwitch: false,
      }),
    findByIdempotency: (_authSubject, idempotencyKey) =>
      Promise.resolve(state.orders.find((order) => order.idempotencyKey === idempotencyKey)),
    create: (input) => {
      (state.createInputs ??= []).push({ orderId: input.orderId });
      if (state.createResults.length === 0) {
        throw new Error('no queued create result');
      }
      const next = state.createResults.shift();
      if (next === undefined || next.status === 'unavailable') {
        return Promise.resolve({ status: 'unavailable' as const });
      }
      if (next.status === 'order_exists') {
        const row = orderRow({
          idempotencyKey: input.idempotencyKey,
          listingId: input.listingId,
          grams: input.grams,
          itemTotalCents: input.itemTotalCents,
          commissionCents: input.commissionCents,
          totalCents: input.totalCents,
          deliveryFeeCents: input.deliveryFeeCents,
          cancelCutoffHours: input.cancelCutoffHours,
          cancelPenaltyCents: input.cancelPenaltyCents,
          reservationExpiresAt: input.reservationExpiresAt,
        });
        state.orders.push(row);
        return Promise.resolve({ status: 'order_exists' as const, row });
      }
      const row = orderRow({
        idempotencyKey: input.idempotencyKey,
        listingId: input.listingId,
        grams: input.grams,
        itemTotalCents: input.itemTotalCents,
        commissionCents: input.commissionCents,
        totalCents: input.totalCents,
        deliveryFeeCents: input.deliveryFeeCents,
        cancelCutoffHours: input.cancelCutoffHours,
        cancelPenaltyCents: input.cancelPenaltyCents,
        reservationExpiresAt: input.reservationExpiresAt,
      });
      state.orders.push(row);
      return Promise.resolve({ status: 'created' as const, row });
    },
    getOrderForBuyer: (orderId) => {
      const found = state.orders.find((order) => order.id === orderId);
      if (found === undefined) {
        return Promise.resolve(undefined);
      }
      return Promise.resolve(
        displayRow({
          id: found.id,
          listingId: found.listingId,
          grams: found.grams,
          itemTotalCents: found.itemTotalCents,
          commissionCents: found.commissionCents,
          totalCents: found.totalCents,
          deliveryFeeCents: found.deliveryFeeCents,
          reservationExpiresAt: found.reservationExpiresAt,
          createdAt: found.createdAt,
          status: found.status,
          idempotencyKey: found.idempotencyKey,
        }),
      );
    },
    listForBuyer: () => Promise.resolve({ orders: [displayRow()], hasMore: false }),
    expireExpiredReservations: () => Promise.resolve(0),
    transitionOrderStatus: () => Promise.resolve({ status: 'conflict' }),
    getOrderById: () => Promise.resolve(undefined),
    reReserveAndMarkPaid: () => Promise.resolve({ status: 'conflict' }),
    expireReservation: () => Promise.resolve({ status: 'no_op' as const }),
  };
  return { service: new OrderService(repository, audit, jobQueue), audit, jobQueue };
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

describe('OrderService', () => {
  it('computes totals, snapshots the cancel policy and audits creation', async () => {
    const state: RepositoryState = { orders: [], createResults: [{ status: 'created' }] };
    const { service, audit } = buildService(state);
    const before = Date.now();

    const order = await service.create(
      actor,
      'key-1',
      { listingId: LISTING_ID, grams: 500 },
      'req-1',
      '1.2.3.4',
      'POST /v1/orders',
    );

    expect(order).toMatchObject({
      id: ORDER_ID,
      status: 'payment_pending',
      listingId: LISTING_ID,
      grams: 500,
      itemTotalCents: 2250,
      totalCents: 2250,
      deliveryFeeCents: 0,
      speciesName: 'Snapper',
      sellerDisplayName: 'IT Fisher',
    });
    expect(new Date(order.reservationExpiresAt).getTime()).toBeGreaterThan(before + 9 * 60_000);
    expect(new Date(order.reservationExpiresAt).getTime()).toBeLessThanOrEqual(
      before + 11 * 60_000,
    );

    const stored = state.orders[0];
    expect(stored?.cancelCutoffHours).toBe(24);
    expect(stored?.cancelPenaltyCents).toBe(1000n);
    expect(stored?.itemTotalCents).toBe(2250n);
    expect(stored?.commissionCents).toBe(225n);

    const entries = audit.entries.filter((entry) => entry.action === 'order_created');
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      actorId: BUYER,
      role: 'buyer',
      entityType: 'order',
      before: null,
    });
    expect(entries[0]?.after).toEqual({
      listingId: LISTING_ID,
      grams: 500,
      itemTotalCents: 2250,
      commissionCents: 225,
      totalCents: 2250,
      deliveryFeeCents: 0,
      reservationExpiresAt: order.reservationExpiresAt,
    });
  });

  it('replays the same idempotency key and body without creating again', async () => {
    const state: RepositoryState = {
      orders: [orderRow({ idempotencyKey: 'key-1' })],
      createResults: [],
    };
    const { service, audit } = buildService(state);

    const order = await service.create(
      actor,
      'key-1',
      { listingId: LISTING_ID, grams: 500 },
      'req-1',
      '1.2.3.4',
      'POST /v1/orders',
    );
    expect(order.id).toBe(ORDER_ID);
    expect(state.orders).toHaveLength(1);
    expect(audit.entries.filter((entry) => entry.action === 'order_created')).toHaveLength(0);
  });

  it('schedules the per-order expiry job with the generated id before creating', async () => {
    const state: RepositoryState = { orders: [], createResults: [{ status: 'created' }] };
    const { service, jobQueue } = buildService(state);
    const before = Date.now();

    await service.create(
      actor,
      'key-1',
      { listingId: LISTING_ID, grams: 500 },
      'req-1',
      '1.2.3.4',
      'POST /v1/orders',
    );

    expect(jobQueue.scheduleCalls).toHaveLength(1);
    const scheduled = jobQueue.scheduleCalls[0];
    expect(scheduled).toBeDefined();
    expect(state.createInputs?.[0]?.orderId).toBe(scheduled?.orderId);
    expect(scheduled?.expiresAt.getTime()).toBeGreaterThan(before + 9 * 60_000);
    expect(scheduled?.expiresAt.getTime()).toBeLessThanOrEqual(before + 11 * 60_000);
  });

  it('aborts creation when the expiry job cannot be scheduled', async () => {
    const state: RepositoryState = { orders: [], createResults: [{ status: 'created' }] };
    const { service, jobQueue, audit } = buildService(state);
    jobQueue.scheduleError = new Error('queue down');

    await expect(
      service.create(
        actor,
        'key-1',
        { listingId: LISTING_ID, grams: 500 },
        'req-1',
        '1.2.3.4',
        'POST /v1/orders',
      ),
    ).rejects.toThrow('queue down');
    expect(state.createInputs ?? []).toHaveLength(0);
    expect(audit.entries.filter((entry) => entry.action === 'order_created')).toHaveLength(1);
  });

  it('does not schedule the expiry job on an idempotent replay', async () => {
    const state: RepositoryState = {
      orders: [orderRow({ idempotencyKey: 'key-1' })],
      createResults: [],
    };
    const { service, jobQueue } = buildService(state);

    await service.create(
      actor,
      'key-1',
      { listingId: LISTING_ID, grams: 500 },
      'req-1',
      '1.2.3.4',
      'POST /v1/orders',
    );
    expect(jobQueue.scheduleCalls).toHaveLength(0);
  });

  it('rejects a same-key request with different details', async () => {
    const state: RepositoryState = { orders: [orderRow()], createResults: [] };
    const { service } = buildService(state);

    const error = await errorOf(
      service.create(
        actor,
        'key-1',
        { listingId: LISTING_ID, grams: 1000 },
        'req-1',
        '1.2.3.4',
        'POST /v1/orders',
      ),
    );
    expect(error.code).toBe('ORDER_EXISTS');
    expect(error.statusCode).toBe(409);
  });

  it('rejects quantities below the listing minimum', async () => {
    const state: RepositoryState = { orders: [], createResults: [] };
    const { service } = buildService(state);

    const error = await errorOf(
      service.create(
        actor,
        'key-1',
        { listingId: LISTING_ID, grams: 400 },
        'req-1',
        '1.2.3.4',
        'POST /v1/orders',
      ),
    );
    expect(error.code).toBe('INVALID_QUANTITY');
    expect(error.statusCode).toBe(400);
  });

  it('maps a lost race to SOLD_OUT and corrects the creation audit', async () => {
    const state: RepositoryState = { orders: [], createResults: [{ status: 'unavailable' }] };
    const { service, audit } = buildService(state);

    const error = await errorOf(
      service.create(
        actor,
        'key-1',
        { listingId: LISTING_ID, grams: 500 },
        'req-1',
        '1.2.3.4',
        'POST /v1/orders',
      ),
    );
    expect(error.code).toBe('SOLD_OUT');
    expect(error.statusCode).toBe(409);

    const entries = audit.entries.filter((entry) => entry.action === 'order_created');
    expect(entries).toHaveLength(2);
    expect(entries[1]?.after).toBeNull();
  });

  it('maps a same-key race replay to the existing order', async () => {
    const state: RepositoryState = { orders: [], createResults: [{ status: 'order_exists' }] };
    const { service, audit } = buildService(state);

    const order = await service.create(
      actor,
      'key-1',
      { listingId: LISTING_ID, grams: 500 },
      'req-1',
      '1.2.3.4',
      'POST /v1/orders',
    );
    expect(order.id).toBe(ORDER_ID);

    const entries = audit.entries.filter((entry) => entry.action === 'order_created');
    expect(entries).toHaveLength(2);
    expect(entries[1]?.after).toBeNull();
  });

  it('fails closed on the kill switch', async () => {
    const state: RepositoryState = { orders: [], createResults: [] };
    const { audit } = buildService(state);
    const repository: OrderRepositoryPort = {
      getOrderableListing: () => Promise.resolve(undefined),
      getActivePlatformSettings: () =>
        Promise.resolve({
          commissionBps: 1000,
          buyerFeeCents: 0n,
          reservationMinutes: 10,
          killSwitch: true,
        }),
      findByIdempotency: () => Promise.resolve(undefined),
      create: () => Promise.resolve({ status: 'unavailable' }),
      getOrderForBuyer: () => Promise.resolve(undefined),
      listForBuyer: () => Promise.resolve({ orders: [], hasMore: false }),
      expireExpiredReservations: () => Promise.resolve(0),
      transitionOrderStatus: () => Promise.resolve({ status: 'conflict' }),
      getOrderById: () => Promise.resolve(undefined),
      reReserveAndMarkPaid: () => Promise.resolve({ status: 'conflict' }),
      expireReservation: () => Promise.resolve({ status: 'no_op' as const }),
    };
    const paused = new OrderService(repository, audit, new FakeJobQueue());

    const error = await errorOf(
      paused.create(
        actor,
        'key-1',
        { listingId: LISTING_ID, grams: 500 },
        'req-1',
        '1.2.3.4',
        'POST /v1/orders',
      ),
    );
    expect(error.code).toBe('ORDERING_PAUSED');
    expect(error.statusCode).toBe(409);
  });

  it('404s an unknown listing', async () => {
    const state: RepositoryState = { orders: [], createResults: [] };
    const { audit } = buildService(state);
    const repository: OrderRepositoryPort = {
      getOrderableListing: () => Promise.resolve(undefined),
      getActivePlatformSettings: () =>
        Promise.resolve({
          commissionBps: 1000,
          buyerFeeCents: 0n,
          reservationMinutes: 10,
          killSwitch: false,
        }),
      findByIdempotency: () => Promise.resolve(undefined),
      create: () => Promise.resolve({ status: 'unavailable' }),
      getOrderForBuyer: () => Promise.resolve(undefined),
      listForBuyer: () => Promise.resolve({ orders: [], hasMore: false }),
      expireExpiredReservations: () => Promise.resolve(0),
      transitionOrderStatus: () => Promise.resolve({ status: 'conflict' }),
      getOrderById: () => Promise.resolve(undefined),
      reReserveAndMarkPaid: () => Promise.resolve({ status: 'conflict' }),
      expireReservation: () => Promise.resolve({ status: 'no_op' as const }),
    };
    const service = new OrderService(repository, audit, new FakeJobQueue());

    const error = await errorOf(
      service.create(
        actor,
        'key-1',
        { listingId: LISTING_ID, grams: 500 },
        'req-1',
        '1.2.3.4',
        'POST /v1/orders',
      ),
    );
    expect(error.code).toBe('NOT_FOUND');
  });

  it('rejects non-published listings and paused sellers as unavailable', async () => {
    const state: RepositoryState = { orders: [], createResults: [] };
    const { audit } = buildService(state);
    for (const override of [
      { status: 'draft' as const },
      { sellerStatus: 'paused' as const },
      { pickupWindowEnd: new Date(Date.now() - 1000) },
      { availableGrams: 400 },
    ]) {
      const repository: OrderRepositoryPort = {
        getOrderableListing: () =>
          Promise.resolve({
            listingId: LISTING_ID,
            sellerAccountId: SELLER_ID,
            sellerStatus: 'approved',
            status: 'published',
            availableGrams: 20_000,
            minGrams: 500,
            pricePerKgCents: 4500n,
            pickupWindowEnd: new Date(Date.now() + 2 * 60 * 60 * 1000),
            cancelCutoffHours: 24,
            cancelPenaltyCents: 1000n,
            ...override,
          }),
        getActivePlatformSettings: () =>
          Promise.resolve({
            commissionBps: 1000,
            buyerFeeCents: 0n,
            reservationMinutes: 10,
            killSwitch: false,
          }),
        findByIdempotency: () => Promise.resolve(undefined),
        create: () => Promise.resolve({ status: 'unavailable' }),
        getOrderForBuyer: () => Promise.resolve(undefined),
        listForBuyer: () => Promise.resolve({ orders: [], hasMore: false }),
        expireExpiredReservations: () => Promise.resolve(0),
        transitionOrderStatus: () => Promise.resolve({ status: 'conflict' }),
        getOrderById: () => Promise.resolve(undefined),
        reReserveAndMarkPaid: () => Promise.resolve({ status: 'conflict' }),
        expireReservation: () => Promise.resolve({ status: 'no_op' as const }),
      };
      const service = new OrderService(repository, audit, new FakeJobQueue());

      const error = await errorOf(
        service.create(
          actor,
          'key-1',
          { listingId: LISTING_ID, grams: 500 },
          'req-1',
          '1.2.3.4',
          'POST /v1/orders',
        ),
      );
      if ('availableGrams' in override) {
        expect(error.code).toBe('SOLD_OUT');
      } else {
        expect(error.code).toBe('LISTING_UNAVAILABLE');
      }
    }
  });

  it('lists buyer orders and rejects a malformed cursor', async () => {
    const state: RepositoryState = { orders: [orderRow()], createResults: [] };
    const { service } = buildService(state);

    const page = await service.list(actor, { limit: 20 });
    expect(page.orders).toHaveLength(1);
    expect(page.nextCursor).toBeNull();

    const error = await errorOf(service.list(actor, { limit: 20, cursor: 'not-a-cursor' }));
    expect(error.code).toBe('VALIDATION_FAILED');
  });

  it('gets an owned order and 404s otherwise', async () => {
    const state: RepositoryState = { orders: [orderRow()], createResults: [] };
    const { service } = buildService(state);

    const order = await service.get(actor, ORDER_ID);
    expect(order.id).toBe(ORDER_ID);

    const repository: OrderRepositoryPort = {
      getOrderableListing: () => Promise.resolve(undefined),
      getActivePlatformSettings: () => Promise.resolve(undefined),
      findByIdempotency: () => Promise.resolve(undefined),
      create: () => Promise.resolve({ status: 'unavailable' }),
      getOrderForBuyer: () => Promise.resolve(undefined),
      listForBuyer: () => Promise.resolve({ orders: [], hasMore: false }),
      expireExpiredReservations: () => Promise.resolve(0),
      transitionOrderStatus: () => Promise.resolve({ status: 'conflict' }),
      getOrderById: () => Promise.resolve(undefined),
      reReserveAndMarkPaid: () => Promise.resolve({ status: 'conflict' }),
      expireReservation: () => Promise.resolve({ status: 'no_op' as const }),
    };
    const empty = new OrderService(repository, new FakeAuditWriter(), new FakeJobQueue());
    const error = await errorOf(empty.get(actor, ORDER_ID));
    expect(error.code).toBe('NOT_FOUND');
  });
});
