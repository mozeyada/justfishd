import { describe, expect, it } from 'vitest';

import { sellerCancellationPolicyBodySchema } from '../src/schemas/admin-sellers.js';

const validBody = {
  cancelCutoffHours: 24,
  cancelPenaltyCents: 1000,
};

describe('sellerCancellationPolicyBodySchema', () => {
  it('accepts a policy within the locked D-LC bounds, including the edges', () => {
    expect(sellerCancellationPolicyBodySchema.safeParse(validBody).success).toBe(true);
    expect(
      sellerCancellationPolicyBodySchema.safeParse({ cancelCutoffHours: 0, cancelPenaltyCents: 0 })
        .success,
    ).toBe(true);
    expect(
      sellerCancellationPolicyBodySchema.safeParse({
        cancelCutoffHours: 72,
        cancelPenaltyCents: 5000,
      }).success,
    ).toBe(true);
  });

  it.each([
    { ...validBody, cancelCutoffHours: -1 },
    { ...validBody, cancelCutoffHours: 73 },
    { ...validBody, cancelCutoffHours: 1.5 },
    { ...validBody, cancelPenaltyCents: -1 },
    { ...validBody, cancelPenaltyCents: 5001 },
    { cancelCutoffHours: 24 },
    { ...validBody, role: 'founder' },
  ])('rejects a policy body outside the bounds or with unknown/missing keys: %j', (candidate) => {
    expect(sellerCancellationPolicyBodySchema.safeParse(candidate).success).toBe(false);
  });
});
