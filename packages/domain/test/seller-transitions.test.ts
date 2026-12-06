import { describe, expect, it } from 'vitest';

import { canTransitionSeller } from '../src/seller.js';
import type { SellerStatus } from '../src/seller.js';

describe('canTransitionSeller (founder review + seller submission, TB.2/A-08)', () => {
  const cases: ReadonlyArray<{
    from: SellerStatus;
    to: SellerStatus;
    allowed: boolean;
  }> = [
    { from: 'pending', to: 'approved', allowed: true },
    { from: 'pending', to: 'rejected', allowed: true },
    { from: 'approved', to: 'paused', allowed: true },
    { from: 'paused', to: 'approved', allowed: true },
    { from: 'draft', to: 'pending', allowed: true },
    { from: 'rejected', to: 'pending', allowed: true },
    { from: 'draft', to: 'approved', allowed: false },
    { from: 'approved', to: 'approved', allowed: false },
    { from: 'approved', to: 'rejected', allowed: false },
    { from: 'approved', to: 'pending', allowed: false },
    { from: 'rejected', to: 'approved', allowed: false },
    { from: 'paused', to: 'paused', allowed: false },
    { from: 'paused', to: 'rejected', allowed: false },
    { from: 'pending', to: 'draft', allowed: false },
    { from: 'pending', to: 'paused', allowed: false },
  ];

  it.each(cases)('$from → $to allowed: $allowed', ({ from, to, allowed }) => {
    expect(canTransitionSeller(from, to)).toBe(allowed);
  });
});
