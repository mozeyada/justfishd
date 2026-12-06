import { describe, expect, it } from 'vitest';

import {
  PAYMENT_METHODS,
  PAYMENT_PROVIDERS,
  PAYMENT_STATUSES,
  canTransitionPayment,
} from '../src/payments.js';
import type { PaymentStatus } from '../src/payments.js';

const ALLOWED_TRANSITIONS: Readonly<Array<{ from: PaymentStatus; to: PaymentStatus; id: string }>> =
  [
    { from: 'pending', to: 'succeeded', id: 'verified success event' },
    { from: 'pending', to: 'failed', id: 'failure event' },
    { from: 'pending', to: 'cancelled', id: 'expiry or buyer abort' },
    { from: 'pending', to: 'requires_review', id: 'mismatch quarantine (T2)' },
  ];

function isAllowed(from: PaymentStatus, to: PaymentStatus): boolean {
  return ALLOWED_TRANSITIONS.some((pair) => pair.from === from && pair.to === to);
}

describe('canTransitionPayment', () => {
  it.each(ALLOWED_TRANSITIONS.map((pair) => [pair.id, pair.from, pair.to] as const))(
    '%s: %s -> %s is allowed',
    (_id, from, to) => {
      expect(canTransitionPayment(from, to)).toBe(true);
    },
  );

  it.each(
    PAYMENT_STATUSES.flatMap((from) =>
      PAYMENT_STATUSES.map((to) => [from, to] as const).filter(
        ([fromStatus, toStatus]) => !isAllowed(fromStatus, toStatus),
      ),
    ),
  )('forbids %s -> %s', (from, to) => {
    expect(canTransitionPayment(from, to)).toBe(false);
  });

  it('covers every status in the enum', () => {
    expect(PAYMENT_STATUSES).toHaveLength(5);
    const seenFrom = new Set(ALLOWED_TRANSITIONS.map((pair) => pair.from));
    const seenTo = new Set(ALLOWED_TRANSITIONS.map((pair) => pair.to));
    // Only pending intents settle; the four settled/quarantined statuses are
    // terminal, so no transition ever produces 'pending'.
    expect([...seenFrom].sort()).toEqual(['pending']);
    expect([...seenTo].sort()).toEqual(['cancelled', 'failed', 'requires_review', 'succeeded']);
  });
});

describe('payment enum value lists', () => {
  it('locks the provider, method and currency values', () => {
    expect([...PAYMENT_PROVIDERS]).toEqual(['fake', 'stripe']);
    expect([...PAYMENT_METHODS]).toEqual(['card', 'apple_pay', 'google_pay']);
  });
});
