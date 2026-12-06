import { describe, expect, it } from 'vitest';

import { expireReservationHandler } from '../src/jobs/expire-reservation.js';

function job(data: object): { id: string; name: string; data: object } {
  return { id: 'job-1', name: 'expire_reservation', data };
}

describe('expireReservationHandler', () => {
  it('expires each order in the batch at the current instant and counts them', async () => {
    const now = new Date('2026-12-06T10:00:00.000Z');
    const calls: Array<{ orderId: string; at: Date }> = [];
    const handler = expireReservationHandler(
      {
        expireReservation: (orderId, at) => {
          calls.push({ orderId, at });
          return Promise.resolve({
            status: orderId === 'no-op-order' ? ('no_op' as const) : ('expired' as const),
          });
        },
      },
      () => now,
    );

    await expect(
      handler([
        job({ orderId: 'order-1' }),
        job({ orderId: 'order-2' }),
        job({ orderId: 'no-op-order' }),
      ]),
    ).resolves.toBe(2);
    expect(calls).toEqual([
      { orderId: 'order-1', at: now },
      { orderId: 'order-2', at: now },
      { orderId: 'no-op-order', at: now },
    ]);
  });

  it('skips malformed payloads so the sweep covers them', async () => {
    const calls: string[] = [];
    const handler = expireReservationHandler({
      expireReservation: (orderId) => {
        calls.push(orderId);
        return Promise.resolve({ status: 'expired' as const });
      },
    });

    await expect(
      handler([job({}), job({ orderId: 42 }), job({ orderId: '' }), job({ orderId: 'order-ok' })]),
    ).resolves.toBe(1);
    expect(calls).toEqual(['order-ok']);
  });

  it('propagates repository failures so pg-boss retries the job', async () => {
    const handler = expireReservationHandler({
      expireReservation: () => Promise.reject(new Error('connection lost')),
    });

    await expect(handler([job({ orderId: 'order-1' })])).rejects.toThrow('connection lost');
  });
});
