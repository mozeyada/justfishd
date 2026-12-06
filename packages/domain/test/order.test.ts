import { describe, expect, it } from 'vitest';

import {
  GRAM_STEP,
  ORDER_EVENT_KINDS,
  ORDER_STATUSES,
  canTransitionOrder,
  checkOrderQuantity,
  commissionCents,
  isReservationExpired,
  itemTotalCents,
} from '../src/order.js';
import type { OrderStatus } from '../src/order.js';
import { CASE_STATUSES, CASE_TYPES } from '../src/cases.js';

describe('itemTotalCents', () => {
  it('returns the exact total for a whole-cent product', () => {
    // 1000 g at A$25.00/kg = A$25.00
    expect(itemTotalCents(2500n, 1000)).toBe(2500n);
  });

  it('rounds half-up at the .5 boundary', () => {
    // 1 g at A$15.00/kg = 1.5 c -> 2 c
    expect(itemTotalCents(1500n, 1)).toBe(2n);
    // 100 g at A$25.05/kg = 250.5 c -> 251 c
    expect(itemTotalCents(2505n, 100)).toBe(251n);
  });

  it('rounds down below the .5 boundary', () => {
    // 1 g at A$12.00/kg = 1.2 c -> 1 c
    expect(itemTotalCents(1200n, 1)).toBe(1n);
  });

  it('returns zero for a zero price', () => {
    expect(itemTotalCents(0n, 100)).toBe(0n);
  });

  it('is exact for every multiple of 100 g at whole-dollar prices', () => {
    for (const grams of [100, 200, 500, 700, 900, 1000, 1500, 2400]) {
      const price = 3799n;
      const expected = (price * BigInt(grams) + 500n) / 1000n;
      expect(itemTotalCents(price, grams)).toBe(expected);
    }
  });
});

describe('commissionCents', () => {
  it('applies the pilot 10% rate', () => {
    expect(commissionCents(2500n, 1000)).toBe(250n);
  });

  it('rounds half-up at the .5 boundary', () => {
    // 10% of 5 c = 0.5 c -> 1 c
    expect(commissionCents(5n, 1000)).toBe(1n);
  });

  it('rounds down below the .5 boundary', () => {
    // 10% of 4 c = 0.4 c -> 0 c
    expect(commissionCents(4n, 1000)).toBe(0n);
  });

  it('returns zero for zero bps', () => {
    expect(commissionCents(999n, 0)).toBe(0n);
  });

  it('keeps commission non-negative and never above the item total for bps in [0, 10000]', () => {
    const totals = [0n, 1n, 4n, 5n, 99n, 250n, 2500n, 1234567n];
    for (const total of totals) {
      for (const bps of [0, 1, 500, 1000, 2500, 10000]) {
        const commission = commissionCents(total, bps);
        expect(commission).toBeGreaterThanOrEqual(0n);
        expect(commission).toBeLessThanOrEqual(total);
      }
    }
  });
});

describe('checkOrderQuantity', () => {
  const min = 500;

  it('accepts the exact listing minimum', () => {
    expect(checkOrderQuantity(500, min)).toEqual({ ok: true });
  });

  it('accepts larger quantities in 100 g steps', () => {
    expect(checkOrderQuantity(600, min)).toEqual({ ok: true });
    expect(checkOrderQuantity(2300, min)).toEqual({ ok: true });
  });

  it('rejects below the minimum', () => {
    const result = checkOrderQuantity(400, min);
    expect(result.ok).toBe(false);
    expect(result.reason).toContain('listing minimum');
  });

  it('rejects quantities not in 100 g steps', () => {
    const result = checkOrderQuantity(550, min);
    expect(result.ok).toBe(false);
    expect(result.reason).toContain(`multiple of ${GRAM_STEP}`);
  });

  it('rejects non-integer grams', () => {
    expect(checkOrderQuantity(500.5, min).ok).toBe(false);
  });

  it('rejects a listing minimum that is not a multiple of the step when the quantity equals it', () => {
    expect(checkOrderQuantity(550, 550).ok).toBe(false);
  });
});

describe('isReservationExpired', () => {
  const expiresAt = new Date('2026-12-06T10:00:00.000Z');

  it('is not expired before the instant', () => {
    expect(isReservationExpired(expiresAt, new Date('2026-12-06T09:59:59.999Z'))).toBe(false);
  });

  it('is expired at the instant', () => {
    expect(isReservationExpired(expiresAt, expiresAt)).toBe(true);
  });

  it('is expired after the instant', () => {
    expect(isReservationExpired(expiresAt, new Date('2026-12-06T10:00:00.001Z'))).toBe(true);
  });
});

// ROADMAP §2.6 required transition tests: one table-driven expectation for
// every allowed T1-T16 status pair and every forbidden source/target pair.
// T1 (creation), T9/T10/T11 (on_hold, no status change) and T15 (partial
// refund in place) are intentionally absent: they are not status transitions.
const ALLOWED_TRANSITIONS: Readonly<Array<{ from: OrderStatus; to: OrderStatus; id: string }>> = [
  { from: 'payment_pending', to: 'paid', id: 'T2' },
  { from: 'payment_pending', to: 'expired', id: 'T3' },
  { from: 'expired', to: 'paid', id: 'T3a' },
  { from: 'expired', to: 'refunded', id: 'T3a' },
  { from: 'paid', to: 'ready', id: 'T4' },
  { from: 'paid', to: 'collected', id: 'T5' },
  { from: 'ready', to: 'collected', id: 'T5' },
  { from: 'paid', to: 'cancelled', id: 'T6a' },
  { from: 'ready', to: 'cancelled', id: 'T6a' },
  { from: 'cancelled', to: 'refunded', id: 'T6b' },
  { from: 'collected', to: 'transfer_pending', id: 'T7' },
  { from: 'transfer_pending', to: 'transferred', id: 'T8' },
  { from: 'transferred', to: 'refunded', id: 'T12' },
  { from: 'paid', to: 'refunded', id: 'T13' },
  { from: 'ready', to: 'refunded', id: 'T13' },
  { from: 'collected', to: 'refunded', id: 'T14' },
  { from: 'transfer_pending', to: 'refunded', id: 'T14' },
  { from: 'paid', to: 'transfer_pending', id: 'T16' },
  { from: 'ready', to: 'transfer_pending', id: 'T16' },
];

function isAllowed(from: OrderStatus, to: OrderStatus): boolean {
  return ALLOWED_TRANSITIONS.some((pair) => pair.from === from && pair.to === to);
}

describe('canTransitionOrder', () => {
  it.each(ALLOWED_TRANSITIONS.map((pair) => [pair.id, pair.from, pair.to] as const))(
    '%s: %s -> %s is allowed',
    (_id, from, to) => {
      expect(canTransitionOrder(from, to)).toBe(true);
    },
  );

  it.each(
    ORDER_STATUSES.flatMap((from) =>
      ORDER_STATUSES.map((to) => [from, to] as const).filter(
        ([fromStatus, toStatus]) => !isAllowed(fromStatus, toStatus),
      ),
    ),
  )('forbids %s -> %s', (from, to) => {
    expect(canTransitionOrder(from, to)).toBe(false);
  });

  it('covers every status in the enum in both directions', () => {
    const seenFrom = new Set(ALLOWED_TRANSITIONS.map((pair) => pair.from));
    const seenTo = new Set(ALLOWED_TRANSITIONS.map((pair) => pair.to));
    expect(ORDER_STATUSES).toHaveLength(9);
    // Nothing transitions into payment_pending or out of refunded (terminal).
    expect([...seenFrom].sort()).toEqual(
      [...ORDER_STATUSES.filter((status) => status !== 'refunded')].sort(),
    );
    expect([...seenTo].sort()).toEqual(
      [...ORDER_STATUSES.filter((status) => status !== 'payment_pending')].sort(),
    );
  });
});

describe('order event kinds', () => {
  it('lists the four locked event kinds', () => {
    expect([...ORDER_EVENT_KINDS]).toEqual([
      'status_changed',
      'cancelled',
      'no_show_reported',
      'handover',
    ]);
  });
});

describe('case types', () => {
  it('lists the four locked case types and open/resolved statuses', () => {
    expect([...CASE_TYPES]).toEqual([
      'buyer_issue',
      'seller_no_show',
      'buyer_no_show',
      'stripe_dispute',
    ]);
    expect([...CASE_STATUSES]).toEqual(['open', 'resolved']);
  });
});
