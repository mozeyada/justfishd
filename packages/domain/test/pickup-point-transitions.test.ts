import { describe, expect, it } from 'vitest';

import { canTransitionPickupPoint } from '../src/pickup-point.js';
import type { PickupPointStatus } from '../src/pickup-point.js';

describe('canTransitionPickupPoint (founder point lifecycle, TB.3)', () => {
  const cases: ReadonlyArray<{
    from: PickupPointStatus;
    to: PickupPointStatus;
    allowed: boolean;
  }> = [
    { from: 'proposed', to: 'approved', allowed: true },
    { from: 'proposed', to: 'inactive', allowed: true },
    { from: 'approved', to: 'inactive', allowed: true },
    { from: 'approved', to: 'proposed', allowed: false },
    { from: 'approved', to: 'approved', allowed: false },
    { from: 'inactive', to: 'approved', allowed: false },
    { from: 'inactive', to: 'proposed', allowed: false },
    { from: 'inactive', to: 'inactive', allowed: false },
    { from: 'proposed', to: 'proposed', allowed: false },
  ];

  it.each(cases)('$from → $to allowed: $allowed', ({ from, to, allowed }) => {
    expect(canTransitionPickupPoint(from, to)).toBe(allowed);
  });
});
