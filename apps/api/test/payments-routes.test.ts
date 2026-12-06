import { describe, expect, it } from 'vitest';

import { AppError } from '@justfishd/contracts';
import type { CheckoutResponse } from '@justfishd/contracts';

import { buildApp } from '../src/app.js';
import type { Env } from '../src/env.js';
import type { PaymentServicePort } from '../src/services/payment-service.js';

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

const checkoutResponse: CheckoutResponse = {
  orderId: ORDER_ID,
  providerIntentId: 'fake_ab12cd34',
  amountCents: 2250,
  currency: 'aud',
  method: null,
  status: 'pending',
};

function buildPaymentsApp(paymentService: PaymentServicePort) {
  const membership = {
    isApprovedMember: () => Promise.resolve(false),
    getSellerAccountIdByUser: () => Promise.resolve(undefined),
    getSellerAccountIdByUserAnyStatus: () => Promise.resolve(undefined),
  };
  return buildApp(env, {
    sellerMembership: membership,
    sellerAccountResolver: membership,
    paymentService,
  });
}

describe('payment routes', () => {
  it('rejects anonymous callers before anything else', async () => {
    const calls: string[] = [];
    const app = await buildPaymentsApp({
      checkout: () => {
        calls.push('checkout');
        return Promise.resolve(checkoutResponse);
      },
      pay: () => {
        calls.push('pay');
        return Promise.resolve(undefined);
      },
      handleEvent: () => {
        calls.push('handleEvent');
        return Promise.resolve({ status: 'ignored' });
      },
    });

    for (const [method, url, payload] of [
      ['POST', `/v1/orders/${ORDER_ID}/checkout`, {}],
      ['POST', `/v1/orders/${ORDER_ID}/pay`, { outcome: 'succeeded' }],
    ] as const) {
      const res = await app.inject({ method, url, payload });
      expect(res.statusCode).toBe(401);
      expect(res.json()).toMatchObject({ code: 'UNAUTHORIZED' });
    }
    expect(calls).toEqual([]);

    await app.close();
  });

  it('requires the Idempotency-Key header on checkout', async () => {
    let called = false;
    const app = await buildPaymentsApp({
      checkout: () => {
        called = true;
        return Promise.resolve(checkoutResponse);
      },
      pay: () => Promise.resolve(undefined),
      handleEvent: () => Promise.resolve({ status: 'ignored' }),
    });

    const missing = await app.inject({
      method: 'POST',
      url: `/v1/orders/${ORDER_ID}/checkout`,
      headers: buyer,
    });
    expect(missing.statusCode).toBe(400);
    expect(missing.json()).toMatchObject({ code: 'IDEMPOTENCY_KEY_REQUIRED' });

    const empty = await app.inject({
      method: 'POST',
      url: `/v1/orders/${ORDER_ID}/checkout`,
      headers: { ...buyer, 'idempotency-key': '   ' },
    });
    expect(empty.statusCode).toBe(400);
    expect(empty.json()).toMatchObject({ code: 'IDEMPOTENCY_KEY_REQUIRED' });

    const tooLong = await app.inject({
      method: 'POST',
      url: `/v1/orders/${ORDER_ID}/checkout`,
      headers: { ...buyer, 'idempotency-key': 'k'.repeat(201) },
    });
    expect(tooLong.statusCode).toBe(400);
    expect(tooLong.json()).toMatchObject({ code: 'VALIDATION_FAILED' });

    expect(called).toBe(false);
    await app.close();
  });

  it('returns the checkout summary with the buyer identity and key', async () => {
    const calls: Array<{ actor: unknown; key: string }> = [];
    const app = await buildPaymentsApp({
      checkout: (actor, _orderId, idempotencyKey) => {
        calls.push({ actor, key: idempotencyKey });
        return Promise.resolve(checkoutResponse);
      },
      pay: () => Promise.resolve(undefined),
      handleEvent: () => Promise.resolve({ status: 'ignored' }),
    });

    const res = await app.inject({
      method: 'POST',
      url: `/v1/orders/${ORDER_ID}/checkout`,
      headers: { ...buyer, 'idempotency-key': 'buyer-key-1' },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual(checkoutResponse);

    expect(calls).toHaveLength(1);
    expect(calls[0]?.key).toBe('buyer-key-1');
    expect(calls[0]?.actor).toMatchObject({
      userId: 'fake_user_alice',
      email: 'alice@example.com',
      role: 'buyer',
    });

    await app.close();
  });

  it('drives the pay simulation with a 204 and no body', async () => {
    const calls: Array<{ actor: unknown; orderId: string; outcome: string }> = [];
    const app = await buildPaymentsApp({
      checkout: () => Promise.resolve(checkoutResponse),
      pay: (actor, orderId, outcome) => {
        calls.push({ actor, orderId, outcome });
        return Promise.resolve(undefined);
      },
      handleEvent: () => Promise.resolve({ status: 'ignored' }),
    });

    const res = await app.inject({
      method: 'POST',
      url: `/v1/orders/${ORDER_ID}/pay`,
      headers: buyer,
      payload: { outcome: 'succeeded' },
    });
    expect(res.statusCode).toBe(204);
    expect(res.body).toBe('');

    expect(calls).toEqual([
      {
        actor: {
          userId: 'fake_user_alice',
          email: 'alice@example.com',
          role: 'buyer',
        },
        orderId: ORDER_ID,
        outcome: 'succeeded',
      },
    ]);

    await app.close();
  });

  it('validates the pay body strictly (A-05)', async () => {
    const app = await buildPaymentsApp({
      checkout: () => Promise.resolve(checkoutResponse),
      pay: () => Promise.resolve(undefined),
      handleEvent: () => Promise.resolve({ status: 'ignored' }),
    });

    const missing = await app.inject({
      method: 'POST',
      url: `/v1/orders/${ORDER_ID}/pay`,
      headers: buyer,
      payload: {},
    });
    expect(missing.statusCode).toBe(400);
    expect(missing.json()).toMatchObject({ code: 'VALIDATION_FAILED' });

    const badOutcome = await app.inject({
      method: 'POST',
      url: `/v1/orders/${ORDER_ID}/pay`,
      headers: buyer,
      payload: { outcome: 'refunded' },
    });
    expect(badOutcome.statusCode).toBe(400);
    expect(badOutcome.json()).toMatchObject({ code: 'VALIDATION_FAILED' });

    const unknownKey = await app.inject({
      method: 'POST',
      url: `/v1/orders/${ORDER_ID}/pay`,
      headers: buyer,
      payload: { outcome: 'succeeded', amountCents: 2250 },
    });
    expect(unknownKey.statusCode).toBe(400);
    expect(unknownKey.json()).toMatchObject({ code: 'VALIDATION_FAILED' });

    await app.close();
  });

  it('maps checkout service errors to their typed envelopes', async () => {
    const app = await buildPaymentsApp({
      checkout: (actor, orderId) => {
        if (orderId === ORDER_ID) {
          return Promise.reject(new AppError('ORDER_NOT_PAYABLE', 'Order is not awaiting payment'));
        }
        return Promise.reject(new AppError('NOT_FOUND', 'Order not found'));
      },
      pay: () => Promise.reject(new AppError('PAYMENT_NOT_FOUND', 'No payable payment intent')),
      handleEvent: () => Promise.resolve({ status: 'ignored' }),
    });

    const notPayable = await app.inject({
      method: 'POST',
      url: `/v1/orders/${ORDER_ID}/checkout`,
      headers: { ...buyer, 'idempotency-key': 'k1' },
    });
    expect(notPayable.statusCode).toBe(409);
    expect(notPayable.json()).toMatchObject({ code: 'ORDER_NOT_PAYABLE' });

    const missing = await app.inject({
      method: 'POST',
      url: '/v1/orders/99999999-9999-4999-8999-999999999999/checkout',
      headers: { ...buyer, 'idempotency-key': 'k1' },
    });
    expect(missing.statusCode).toBe(404);
    expect(missing.json()).toMatchObject({ code: 'NOT_FOUND' });

    const noPayment = await app.inject({
      method: 'POST',
      url: `/v1/orders/${ORDER_ID}/pay`,
      headers: buyer,
      payload: { outcome: 'succeeded' },
    });
    expect(noPayment.statusCode).toBe(404);
    expect(noPayment.json()).toMatchObject({ code: 'PAYMENT_NOT_FOUND' });

    await app.close();
  });
});
