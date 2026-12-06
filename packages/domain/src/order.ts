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

// ROADMAP §2.6 T1-T16: the single allowed order transition map. Creation
// (T1) and the no-status-change paths (T9/T10/T11 set `on_hold`; T15 records
// `refunded_cents` in place) are not status transitions and live elsewhere.
const ORDER_TRANSITIONS: Readonly<Record<OrderStatus, readonly OrderStatus[]>> = {
  payment_pending: ['paid', 'expired'], // T2 verified payment, T3 expiry
  expired: ['paid', 'refunded'], // T3a late payment re-reserve or full refund
  paid: ['ready', 'collected', 'cancelled', 'refunded', 'transfer_pending'], // T4, T5, T6a, T13, T16
  ready: ['collected', 'cancelled', 'refunded', 'transfer_pending'], // T5, T6a, T13, T16
  collected: ['transfer_pending', 'refunded'], // T7, T14
  transfer_pending: ['transferred', 'refunded'], // T8, T14
  transferred: ['refunded'], // T12 full refund after transfer
  cancelled: ['refunded'], // T6b verified refund success
  refunded: [], // terminal
};

export function canTransitionOrder(from: OrderStatus, to: OrderStatus): boolean {
  return ORDER_TRANSITIONS[from].includes(to);
}

// §5.1 order_events: append-only event kinds (status changes, cancellations,
// no-show reports and handover acceptances).
export const ORDER_EVENT_KINDS = [
  'status_changed',
  'cancelled',
  'no_show_reported',
  'handover',
] as const;
export type OrderEventKind = (typeof ORDER_EVENT_KINDS)[number];
