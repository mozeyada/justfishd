import { describe, expect, it } from 'vitest';

import {
  GRAM_STEP,
  checkOrderQuantity,
  commissionCents,
  isReservationExpired,
  itemTotalCents,
} from '../src/order.js';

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
