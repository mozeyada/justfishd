import { z } from 'zod';

export const ORDER_STATUS_VALUES = [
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

export const orderStatusSchema = z.enum(ORDER_STATUS_VALUES);

export type OrderStatusDto = z.infer<typeof orderStatusSchema>;

// Order weight: integer grams in 100 g steps; the listing minimum is enforced
// by the service against the listing row (A-ORDER-MIN).
export const createOrderBodySchema = z
  .object({
    listingId: z.uuid(),
    grams: z
      .number()
      .int()
      .min(100)
      .refine((grams) => grams % 100 === 0, 'grams must be a multiple of 100'),
  })
  .strict();

export type CreateOrderBody = z.infer<typeof createOrderBodySchema>;

// Money fields are integer JSON numbers of AUD cents (JSON cannot carry
// bigint; the API serializes from bigint DB columns).
export const orderSchema = z.object({
  id: z.uuid(),
  status: orderStatusSchema,
  listingId: z.uuid(),
  grams: z.number().int(),
  itemTotalCents: z.number().int(),
  deliveryFeeCents: z.number().int(),
  totalCents: z.number().int(),
  reservationExpiresAt: z.iso.datetime(),
  speciesName: z.string(),
  sellerDisplayName: z.string(),
  pickupPointName: z.string(),
  pickupPointAddress: z.string(),
  pickupWindowStart: z.iso.datetime(),
  pickupWindowEnd: z.iso.datetime(),
  createdAt: z.iso.datetime(),
});

export type OrderDto = z.infer<typeof orderSchema>;

export const orderListQuerySchema = z.object({
  cursor: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export type OrderListQuery = z.infer<typeof orderListQuerySchema>;

export const orderListResponseSchema = z.object({
  orders: z.array(orderSchema),
  nextCursor: z.string().nullable(),
});

export type OrderListResponse = z.infer<typeof orderListResponseSchema>;

export const orderIdParamsSchema = z.object({
  orderId: z.uuid(),
});

// Payment status as seen by the buyer (TC.3). Mirrors the domain payment
// statuses; succeeded/failed/cancelled/requires_review are terminal from the
// client's perspective.
export const PAYMENT_STATUS_DTO_VALUES = [
  'pending',
  'succeeded',
  'failed',
  'cancelled',
  'requires_review',
] as const;

export const paymentStatusDtoSchema = z.enum(PAYMENT_STATUS_DTO_VALUES);

// POST /v1/orders/:orderId/checkout — the fake provider (Stage C) returns a
// checkout summary; Stage D replaces this shape with Stripe client_secret.
export const checkoutResponseSchema = z.object({
  orderId: z.uuid(),
  providerIntentId: z.string(),
  amountCents: z.number().int(),
  currency: z.string(),
  method: z.enum(['card', 'apple_pay', 'google_pay']).nullable(),
  status: paymentStatusDtoSchema,
});

export type CheckoutResponse = z.infer<typeof checkoutResponseSchema>;

// POST /v1/orders/:orderId/pay — the buyer's Stage-C fake "pay" button.
export const payOrderBodySchema = z
  .object({
    outcome: z.enum(['succeeded', 'failed']),
  })
  .strict();

export type PayOrderBody = z.infer<typeof payOrderBodySchema>;
