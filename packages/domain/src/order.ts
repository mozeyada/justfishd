export const ORDER_STATUSES = [
  'payment_pending',
  'expired',
  'paid',
  'ready',
  'collected',
  'transfer_pending',
  'transferred',
  'cancelled',
  'refunded',
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const GRAM_STEP = 100;

// §7 money rules: round-half-up using integer arithmetic only, never floats.
// item_total_cents = round_half_up(price_per_kg_cents * grams / 1000).
export function itemTotalCents(pricePerKgCents: bigint, grams: number): bigint {
  return (pricePerKgCents * BigInt(grams) + 500n) / 1000n;
}

// commission_cents = round_half_up(item_total_cents * bps / 10000).
export function commissionCents(itemTotalCents: bigint, bps: number): bigint {
  return (itemTotalCents * BigInt(bps) + 5000n) / 10000n;
}

export interface QuantityCheck {
  readonly ok: boolean;
  readonly reason?: string;
}

// Weight: integer grams, 100 g steps, never below the listing minimum
// (A-ORDER-MIN). The listing minimum is already >= 100 and a multiple of 100
// by the listing contract, so the minimum bound covers positivity.
export function checkOrderQuantity(grams: number, minGrams: number): QuantityCheck {
  if (!Number.isInteger(grams) || grams < minGrams) {
    return { ok: false, reason: `grams must be at least the listing minimum of ${minGrams}` };
  }
  if (grams % GRAM_STEP !== 0) {
    return { ok: false, reason: `grams must be a multiple of ${GRAM_STEP}` };
  }
  return { ok: true };
}

// T3: the reservation expires at the instant of `expiresAt`.
export function isReservationExpired(expiresAt: Date, now: Date): boolean {
  return now.getTime() >= expiresAt.getTime();
}
