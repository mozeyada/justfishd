export const SELLER_STATUSES = ['draft', 'pending', 'approved', 'rejected', 'paused'] as const;
export type SellerStatus = (typeof SELLER_STATUSES)[number];

// Seller-side submission transitions (draft → pending, rejected → pending)
// come from the sign-up flow (A-08); the founder review set (TB.2) covers
// pending → approved|rejected, approved → paused, paused → approved.
const SELLER_TRANSITIONS: Readonly<Record<SellerStatus, readonly SellerStatus[]>> = {
  draft: ['pending'],
  pending: ['approved', 'rejected'],
  approved: ['paused'],
  rejected: ['pending'],
  paused: ['approved'],
};

export function canTransitionSeller(from: SellerStatus, to: SellerStatus): boolean {
  return SELLER_TRANSITIONS[from].includes(to);
}

export const SELLER_PRIMARY_METHODS = ['line', 'net', 'other'] as const;
export type SellerPrimaryMethod = (typeof SELLER_PRIMARY_METHODS)[number];

// D-LC platform bounds (decided 28 November 2026): sellers may override the
// platform default for future orders, within these bounds.
export const CANCELLATION_POLICY_BOUNDS = {
  cutoffHours: { min: 0, max: 72, default: 24 },
  penaltyCents: { min: 0n, max: 5000n, default: 1000n },
} as const;

export interface CancellationPolicy {
  readonly cancelCutoffHours: number;
  readonly cancelPenaltyCents: bigint;
}

export type CancellationPolicyParseResult =
  | { readonly ok: true; readonly value: CancellationPolicy }
  | { readonly ok: false; readonly reason: string };

export function parseCancellationPolicy(
  cutoffHours: number,
  penaltyCents: bigint,
): CancellationPolicyParseResult {
  const { cutoffHours: cutoff, penaltyCents: penalty } = CANCELLATION_POLICY_BOUNDS;
  if (!Number.isInteger(cutoffHours) || cutoffHours < cutoff.min || cutoffHours > cutoff.max) {
    return {
      ok: false,
      reason: `cancel_cutoff_hours must be an integer between ${cutoff.min} and ${cutoff.max}`,
    };
  }
  if (penaltyCents < penalty.min || penaltyCents > penalty.max) {
    return {
      ok: false,
      reason: `cancel_penalty_cents must be between ${penalty.min} and ${penalty.max}`,
    };
  }
  return { ok: true, value: { cancelCutoffHours: cutoffHours, cancelPenaltyCents: penaltyCents } };
}

export interface LateCancellationInput {
  readonly policy: CancellationPolicy;
  readonly pickupWindowStart: Date;
  readonly cancelledAt: Date;
}

export interface LateCancellationEvaluation {
  readonly isLate: boolean;
  readonly penaltyCents: bigint;
}

// D-LC boundary convention: free exactly at the cutoff instant, late strictly
// after it ("free of charge up to 24 hours before the pickup window starts").
export function evaluateLateCancellation(input: LateCancellationInput): LateCancellationEvaluation {
  const cutoffInstant = new Date(
    input.pickupWindowStart.getTime() - input.policy.cancelCutoffHours * 3_600_000,
  );
  const isLate = input.cancelledAt.getTime() > cutoffInstant.getTime();
  return { isLate, penaltyCents: isLate ? input.policy.cancelPenaltyCents : 0n };
}
