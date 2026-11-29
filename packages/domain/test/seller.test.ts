import { describe, expect, it } from 'vitest';

import {
  CANCELLATION_POLICY_BOUNDS,
  evaluateLateCancellation,
  parseCancellationPolicy,
} from '../src/seller.js';
import type { CancellationPolicy } from '../src/seller.js';

describe('parseCancellationPolicy', () => {
  const cases = [
    {
      name: 'platform defaults',
      cutoff: CANCELLATION_POLICY_BOUNDS.cutoffHours.default,
      penalty: CANCELLATION_POLICY_BOUNDS.penaltyCents.default,
      ok: true,
    },
    {
      name: 'minimum bounds',
      cutoff: CANCELLATION_POLICY_BOUNDS.cutoffHours.min,
      penalty: CANCELLATION_POLICY_BOUNDS.penaltyCents.min,
      ok: true,
    },
    {
      name: 'maximum bounds',
      cutoff: CANCELLATION_POLICY_BOUNDS.cutoffHours.max,
      penalty: CANCELLATION_POLICY_BOUNDS.penaltyCents.max,
      ok: true,
    },
    {
      name: 'zero penalty with maximum cutoff',
      cutoff: CANCELLATION_POLICY_BOUNDS.cutoffHours.max,
      penalty: 0n,
      ok: true,
    },
    { name: 'cutoff below minimum', cutoff: -1, penalty: 1000n, ok: false },
    { name: 'cutoff above maximum', cutoff: 73, penalty: 1000n, ok: false },
    { name: 'non-integer cutoff', cutoff: 1.5, penalty: 1000n, ok: false },
    { name: 'NaN cutoff', cutoff: Number.NaN, penalty: 1000n, ok: false },
    { name: 'negative penalty', cutoff: 24, penalty: -1n, ok: false },
    { name: 'penalty above maximum', cutoff: 24, penalty: 5001n, ok: false },
  ] as const;

  it.each(cases)('$name', ({ cutoff, penalty, ok }) => {
    const result = parseCancellationPolicy(cutoff, penalty);
    expect(result.ok).toBe(ok);
    if (result.ok) {
      expect(result.value).toEqual({ cancelCutoffHours: cutoff, cancelPenaltyCents: penalty });
    } else {
      expect(typeof result.reason).toBe('string');
    }
  });

  it('rejects an unparseable cutoff', () => {
    expect(parseCancellationPolicy(Number.POSITIVE_INFINITY, 1000n).ok).toBe(false);
  });
});

describe('evaluateLateCancellation', () => {
  const windowStart = new Date('2026-11-29T09:00:00.000Z');
  const hour = 3_600_000;

  const cases = [
    {
      name: 'free exactly at the cutoff instant',
      policy: { cancelCutoffHours: 24, cancelPenaltyCents: 1000n },
      cancelledAt: new Date(windowStart.getTime() - 24 * hour),
      isLate: false,
      penaltyCents: 0n,
    },
    {
      name: 'free well before the cutoff',
      policy: { cancelCutoffHours: 24, cancelPenaltyCents: 1000n },
      cancelledAt: new Date(windowStart.getTime() - 48 * hour),
      isLate: false,
      penaltyCents: 0n,
    },
    {
      name: 'late one second after the cutoff',
      policy: { cancelCutoffHours: 24, cancelPenaltyCents: 1000n },
      cancelledAt: new Date(windowStart.getTime() - 24 * hour + 1000),
      isLate: true,
      penaltyCents: 1000n,
    },
    {
      name: 'late after the window has started',
      policy: { cancelCutoffHours: 24, cancelPenaltyCents: 1000n },
      cancelledAt: new Date(windowStart.getTime() + hour),
      isLate: true,
      penaltyCents: 1000n,
    },
    {
      name: 'zero cutoff is free exactly at the window start',
      policy: { cancelCutoffHours: 0, cancelPenaltyCents: 1000n },
      cancelledAt: windowStart,
      isLate: false,
      penaltyCents: 0n,
    },
    {
      name: 'zero cutoff is late one second after the window start',
      policy: { cancelCutoffHours: 0, cancelPenaltyCents: 1000n },
      cancelledAt: new Date(windowStart.getTime() + 1000),
      isLate: true,
      penaltyCents: 1000n,
    },
    {
      name: 'maximum cutoff is free at 72 hours before',
      policy: { cancelCutoffHours: 72, cancelPenaltyCents: 5000n },
      cancelledAt: new Date(windowStart.getTime() - 72 * hour),
      isLate: false,
      penaltyCents: 0n,
    },
    {
      name: 'maximum cutoff charges the override amount at 71 hours before',
      policy: { cancelCutoffHours: 72, cancelPenaltyCents: 5000n },
      cancelledAt: new Date(windowStart.getTime() - 71 * hour),
      isLate: true,
      penaltyCents: 5000n,
    },
    {
      name: 'a zero penalty stays zero when late',
      policy: { cancelCutoffHours: 24, cancelPenaltyCents: 0n },
      cancelledAt: new Date(windowStart.getTime() - hour),
      isLate: true,
      penaltyCents: 0n,
    },
  ] as const;

  it.each(cases)('$name', ({ policy, cancelledAt, isLate, penaltyCents }) => {
    expect(
      evaluateLateCancellation({ policy, pickupWindowStart: windowStart, cancelledAt }),
    ).toEqual({
      isLate,
      penaltyCents,
    });
  });

  it('returns only zero or the policy amount, and isLate matches the charge', () => {
    const policies: readonly CancellationPolicy[] = [
      { cancelCutoffHours: 24, cancelPenaltyCents: 1000n },
      { cancelCutoffHours: 0, cancelPenaltyCents: 0n },
      { cancelCutoffHours: 72, cancelPenaltyCents: 5000n },
    ];
    for (const policy of policies) {
      for (let hoursBefore = -24; hoursBefore <= 96; hoursBefore++) {
        const result = evaluateLateCancellation({
          policy,
          pickupWindowStart: windowStart,
          cancelledAt: new Date(windowStart.getTime() - hoursBefore * hour),
        });
        expect(
          result.penaltyCents === 0n || result.penaltyCents === policy.cancelPenaltyCents,
        ).toBe(true);
        expect(result.penaltyCents >= 0n).toBe(true);
        if (policy.cancelPenaltyCents > 0n) {
          expect(result.isLate).toBe(result.penaltyCents > 0n);
        }
      }
    }
  });

  it('is monotonic: a later cancellation is never less late', () => {
    const policy = { cancelCutoffHours: 24, cancelPenaltyCents: 1000n };
    for (let minutes = 0; minutes < 24 * 60; minutes++) {
      const earlier = evaluateLateCancellation({
        policy,
        pickupWindowStart: windowStart,
        cancelledAt: new Date(windowStart.getTime() - (24 * 60 - minutes) * 60_000),
      });
      const later = evaluateLateCancellation({
        policy,
        pickupWindowStart: windowStart,
        cancelledAt: new Date(windowStart.getTime() - (24 * 60 - minutes - 1) * 60_000),
      });
      if (earlier.isLate) {
        expect(later.isLate).toBe(true);
      }
    }
  });
});
