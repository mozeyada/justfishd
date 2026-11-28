import { describe, expect, it } from 'vitest';

import { CANCELLATION_POLICY_BOUNDS, parseCancellationPolicy } from '../src/seller.js';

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
