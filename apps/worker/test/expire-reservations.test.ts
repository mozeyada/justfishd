import { describe, expect, it } from 'vitest';

import { expireReservationsHandler } from '../src/jobs/expire-reservations.js';

describe('expireReservationsHandler', () => {
  it('expires overdue reservations through the repository at the current instant', async () => {
    const now = new Date('2026-12-06T10:00:00.000Z');
    const calls: Date[] = [];
    const handler = expireReservationsHandler(
      {
        expireExpiredReservations: (at) => {
          calls.push(at);
          return Promise.resolve(3);
        },
      },
      () => now,
    );

    await expect(handler([])).resolves.toBe(3);
    expect(calls).toEqual([now]);
  });

  it('propagates repository failures so pg-boss retries the job', async () => {
    const handler = expireReservationsHandler({
      expireExpiredReservations: () => Promise.reject(new Error('connection lost')),
    });

    await expect(handler([])).rejects.toThrow('connection lost');
  });
});
