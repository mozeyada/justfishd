import { describe, expect, it } from 'vitest';

import { AppError } from '@justfishd/contracts';
import type { OrderDto, OrderListResponse } from '@justfishd/contracts';

import { buildApp } from '../src/app.js';
import type { Env } from '../src/env.js';
import type { OrderServicePort } from '../src/services/order-service.js';

const env: Env = {
  DATABASE_URL: 'postgres://justfishd_app:justfishd_app@localhost:5432/justfishd',
  API_PORT: 4000,
  LOG_LEVEL: 'silent',
  NODE_ENV: 'test',
  IDENTITY_PROVIDER: 'fake',
  FOUNDER_ALLOWLIST: 'fake_user_zee',
};

const buyer = { authorization: 'Bearer fake_buyer_alice' };
const ORDER_ID = '22222222-2222-4222-8222-222222222222';
const LISTING_ID = '33333333-3333-4333-8333-333333333333';

function dto(overrides: Partial<OrderDto> = {}): OrderDto {
  return {
    id: ORDER_ID,
    status: 'payment_pending',
    listingId: LISTING_ID,
    grams: 500,
    itemTotalCents: 2250,
    deliveryFeeCents: 0,
    totalCents: 2250,
    reservationExpiresAt: '2026-12-06T10:10:00.000Z',
    speciesName: 'Snapper',
    sellerDisplayName: 'IT Fisher',
    pickupPointName: 'Manly',
    pickupPointAddress: '1 Wyvernleigh Cl, Manly QLD 4179',
    pickupWindowStart: '2026-12-07T02:00:00.000Z',
    pickupWindowEnd: '2026-12-07T04:00:00.000Z',
    createdAt: '2026-12-06T10:00:00.000Z',
    ...overrides,
  };
}

async function buildOrdersApp(service: OrderServicePort) {
  const membership = {
    isApprovedMember: () => Promise.resolve(false),
    getSellerAccountIdByUser: () => Promise.resolve(undefined),
    getSellerAccountIdByUserAnyStatus: () => Promise.resolve(undefined),
  };
  const app = await buildApp(env, {
    sellerMembership: membership,
    sellerAccountResolver: membership,
    orderService: service,
  });
  return app;
}

describe('order routes', () => {
  it('rejects anonymous callers before anything else', async () => {
    const calls: string[] = [];
    const app = await buildOrdersApp({
      create: () => {
        calls.push('create');
        return Promise.resolve(dto());
      },
      list: () => {
        calls.push('list');
        return Promise.resolve({ orders: [], nextCursor: null });
      },
      get: () => {
        calls.push('get');
        return Promise.resolve(dto());
      },
    });

    for (const [method, url] of [
      ['POST', '/v1/orders'],
      ['GET', '/v1/orders'],
      ['GET', `/v1/orders/${ORDER_ID}`],
    ] as const) {
      const res = await app.inject({ method, url });
      expect(res.statusCode).toBe(401);
      expect(res.json()).toMatchObject({ code: 'UNAUTHORIZED' });
    }
    expect(calls).toEqual([]);

    await app.close();
  });

  it('requires the Idempotency-Key header on order creation', async () => {
    let created = false;
    const app = await buildOrdersApp({
      create: () => {
        created = true;
        return Promise.resolve(dto());
      },
      list: (): Promise<OrderListResponse> => Promise.resolve({ orders: [], nextCursor: null }),
      get: () => Promise.resolve(dto()),
    });

    const missing = await app.inject({
      method: 'POST',
      url: '/v1/orders',
      headers: buyer,
      payload: { listingId: LISTING_ID, grams: 500 },
    });
    expect(missing.statusCode).toBe(400);
    expect(missing.json()).toMatchObject({ code: 'IDEMPOTENCY_KEY_REQUIRED' });

    const empty = await app.inject({
      method: 'POST',
      url: '/v1/orders',
      headers: { ...buyer, 'idempotency-key': '   ' },
      payload: { listingId: LISTING_ID, grams: 500 },
    });
    expect(empty.statusCode).toBe(400);
    expect(empty.json()).toMatchObject({ code: 'IDEMPOTENCY_KEY_REQUIRED' });

    const tooLong = await app.inject({
      method: 'POST',
      url: '/v1/orders',
      headers: { ...buyer, 'idempotency-key': 'k'.repeat(201) },
      payload: { listingId: LISTING_ID, grams: 500 },
    });
    expect(tooLong.statusCode).toBe(400);
    expect(tooLong.json()).toMatchObject({ code: 'VALIDATION_FAILED' });

    expect(created).toBe(false);
    await app.close();
  });

  it('creates an order with the idempotency key and buyer identity', async () => {
    const calls: Array<{ actor: unknown; key: string; body: unknown }> = [];
    const app = await buildOrdersApp({
      create: (actor, idempotencyKey, body) => {
        calls.push({ actor, key: idempotencyKey, body });
        return Promise.resolve(dto());
      },
      list: (): Promise<OrderListResponse> => Promise.resolve({ orders: [], nextCursor: null }),
      get: () => Promise.resolve(dto()),
    });

    const res = await app.inject({
      method: 'POST',
      url: '/v1/orders',
      headers: { ...buyer, 'idempotency-key': 'buyer-key-1' },
      payload: { listingId: LISTING_ID, grams: 500 },
    });
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({ id: ORDER_ID, status: 'payment_pending', grams: 500 });

    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({
      key: 'buyer-key-1',
      body: { listingId: LISTING_ID, grams: 500 },
    });
    expect(calls[0]?.actor).toMatchObject({
      userId: 'fake_user_alice',
      email: 'alice@example.com',
      role: 'buyer',
    });

    await app.close();
  });

  it('validates the body and rejects unknown keys (A-05)', async () => {
    const app = await buildOrdersApp({
      create: () => Promise.resolve(dto()),
      list: (): Promise<OrderListResponse> => Promise.resolve({ orders: [], nextCursor: null }),
      get: () => Promise.resolve(dto()),
    });

    const badGrams = await app.inject({
      method: 'POST',
      url: '/v1/orders',
      headers: { ...buyer, 'idempotency-key': 'k1' },
      payload: { listingId: LISTING_ID, grams: 150 },
    });
    expect(badGrams.statusCode).toBe(400);
    expect(badGrams.json()).toMatchObject({ code: 'VALIDATION_FAILED' });

    const unknownKey = await app.inject({
      method: 'POST',
      url: '/v1/orders',
      headers: { ...buyer, 'idempotency-key': 'k1' },
      payload: { listingId: LISTING_ID, grams: 500, pricePerKgCents: 4500 },
    });
    expect(unknownKey.statusCode).toBe(400);
    expect(unknownKey.json()).toMatchObject({ code: 'VALIDATION_FAILED' });

    await app.close();
  });

  it('maps service errors to their typed envelopes', async () => {
    const app = await buildOrdersApp({
      create: () => Promise.reject(new AppError('SOLD_OUT', 'Not enough stock remaining')),
      list: (): Promise<OrderListResponse> => Promise.resolve({ orders: [], nextCursor: null }),
      get: () => Promise.reject(new AppError('NOT_FOUND', 'Order not found')),
    });

    const soldOut = await app.inject({
      method: 'POST',
      url: '/v1/orders',
      headers: { ...buyer, 'idempotency-key': 'k1' },
      payload: { listingId: LISTING_ID, grams: 500 },
    });
    expect(soldOut.statusCode).toBe(409);
    expect(soldOut.json()).toMatchObject({ code: 'SOLD_OUT' });

    const missing = await app.inject({
      method: 'GET',
      url: `/v1/orders/${ORDER_ID}`,
      headers: buyer,
    });
    expect(missing.statusCode).toBe(404);
    expect(missing.json()).toMatchObject({ code: 'NOT_FOUND' });

    await app.close();
  });

  it('lists and gets buyer orders', async () => {
    const app = await buildOrdersApp({
      create: () => Promise.resolve(dto()),
      list: () => Promise.resolve({ orders: [dto()], nextCursor: null }),
      get: () => Promise.resolve(dto({ status: 'paid' })),
    });

    const list = await app.inject({ method: 'GET', url: '/v1/orders', headers: buyer });
    expect(list.statusCode).toBe(200);
    expect(list.json()).toEqual({ orders: [dto()], nextCursor: null });

    const got = await app.inject({
      method: 'GET',
      url: `/v1/orders/${ORDER_ID}`,
      headers: buyer,
    });
    expect(got.statusCode).toBe(200);
    expect(got.json()).toMatchObject({ id: ORDER_ID, status: 'paid' });

    const badId = await app.inject({ method: 'GET', url: '/v1/orders/not-a-uuid', headers: buyer });
    expect(badId.statusCode).toBe(400);
    expect(badId.json()).toMatchObject({ code: 'VALIDATION_FAILED' });

    await app.close();
  });
});
