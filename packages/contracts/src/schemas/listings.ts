import { z } from 'zod';

import { sellerPrimaryMethodSchema } from './admin-sellers.js';

export const LISTING_STATUS_VALUES = ['draft', 'published', 'closed', 'cancelled'] as const;

export const listingStatusSchema = z.enum(LISTING_STATUS_VALUES);

export type ListingStatusDto = z.infer<typeof listingStatusSchema>;

// Grams are integers in 100 g steps (A-ORDER-MIN); the listing total is never
// below its own minimum.
const gramsSchema = z
  .number()
  .int()
  .min(100)
  .refine((grams) => grams % 100 === 0, 'grams must be a multiple of 100');

const isoFutureBounded = z.iso.datetime().refine((value) => {
  const at = new Date(value).getTime();
  // A five-minute skew tolerance for clock differences; caught_at is display
  // data and a far-future date would be nonsense.
  return at <= Date.now() + 5 * 60 * 1000;
}, 'must not be in the future');

// Create and update share the same shape; content edits are restricted to
// draft listings by the service (published listings only move status).
// is_share is pilot-excluded (D-02b post-pilot) and never accepted from
// clients; the column stays defaulted in the database.
export const listingBodySchema = z
  .object({
    vesselId: z.uuid(),
    speciesId: z.uuid(),
    pickupPointId: z.uuid(),
    totalGrams: gramsSchema,
    minGrams: gramsSchema,
    pricePerKgCents: z.number().int().min(1).max(100_000_000),
    caughtAt: isoFutureBounded,
    method: sellerPrimaryMethodSchema,
    port: z.string().min(1).max(120).nullable().default(null),
    area: z.string().min(1).max(120),
    sizeNote: z.string().max(60).nullable().default(null),
    // Server-generated upload key only (audit Medium 2a): the photo upload
    // route produces `listings/<uuid>.jpg`; clients must never invent keys
    // pointing at other prefixes.
    photoKey: z
      .string()
      .regex(
        /^listings\/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.jpg$/,
      ),
    pickupWindowStart: z.iso.datetime(),
    pickupWindowEnd: z.iso.datetime(),
  })
  .refine((body) => body.totalGrams >= body.minGrams, {
    message: 'totalGrams must be at least minGrams',
    path: ['totalGrams'],
  })
  .refine(
    (body) => new Date(body.pickupWindowEnd).getTime() > new Date(body.pickupWindowStart).getTime(),
    { message: 'pickupWindowEnd must be after pickupWindowStart', path: ['pickupWindowEnd'] },
  )
  // L5: the pickup window is 60-240 minutes — enforced at the schema so Stage C
  // reservations can depend on it.
  .refine(
    (body) => {
      const start = new Date(body.pickupWindowStart).getTime();
      const end = new Date(body.pickupWindowEnd).getTime();
      const minutes = (end - start) / 60_000;
      return minutes >= 60 && minutes <= 240;
    },
    { message: 'pickupWindow must be between 60 and 240 minutes (L5)', path: ['pickupWindowEnd'] },
  )
  .refine((body) => new Date(body.pickupWindowStart).getTime() > Date.now(), {
    message: 'pickupWindowStart must be in the future',
    path: ['pickupWindowStart'],
  })
  .strict();

export type ListingBody = z.infer<typeof listingBodySchema>;

export const listingSummarySchema = z.object({
  id: z.uuid(),
  status: listingStatusSchema,
  speciesId: z.uuid(),
  speciesName: z.string(),
  totalGrams: z.number().int(),
  availableGrams: z.number().int(),
  minGrams: z.number().int(),
  pricePerKgCents: z.number().int(),
  caughtAt: z.iso.datetime(),
  pickupWindowStart: z.iso.datetime(),
  pickupWindowEnd: z.iso.datetime(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

export type ListingSummary = z.infer<typeof listingSummarySchema>;

export const sellerListingListQuerySchema = z.object({
  status: listingStatusSchema.optional(),
  cursor: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export type SellerListingListQuery = z.infer<typeof sellerListingListQuerySchema>;

export const sellerListingListResponseSchema = z.object({
  listings: z.array(listingSummarySchema),
  nextCursor: z.string().nullable(),
});

export type SellerListingListResponse = z.infer<typeof sellerListingListResponseSchema>;

// Public catalogue: published listings with remaining stock only. The photo
// is served through the private photo API (TB.7); until then the public
// summary carries no photo field.
export const publicListingSummarySchema = z.object({
  id: z.uuid(),
  sellerDisplayName: z.string(),
  boatName: z.string().nullable(),
  vesselName: z.string(),
  boatMark: z.string(),
  speciesName: z.string(),
  pricePerKgCents: z.number().int(),
  availableGrams: z.number().int(),
  minGrams: z.number().int(),
  sizeNote: z.string().nullable(),
  pickupPointName: z.string(),
  pickupPointAddress: z.string(),
  pickupWindowStart: z.iso.datetime(),
  pickupWindowEnd: z.iso.datetime(),
  caughtAt: z.iso.datetime(),
});

export type PublicListingSummary = z.infer<typeof publicListingSummarySchema>;

export const publicListingListQuerySchema = z
  .object({
    cursor: z.string().max(200).optional(),
    limit: z.coerce.number().int().min(1).max(50).default(20),
  })
  .strict();

export type PublicListingListQuery = z.infer<typeof publicListingListQuerySchema>;

export const publicListingListResponseSchema = z.object({
  listings: z.array(publicListingSummarySchema),
  nextCursor: z.string().nullable(),
});

export type PublicListingListResponse = z.infer<typeof publicListingListResponseSchema>;

export const publicListingDetailSchema = publicListingSummarySchema.extend({
  method: sellerPrimaryMethodSchema,
  port: z.string().nullable(),
  area: z.string(),
  handlingNote: z.string().nullable(),
  cookingTip: z.string().nullable(),
  bio: z.string().nullable(),
});

export type PublicListingDetail = z.infer<typeof publicListingDetailSchema>;

export const listingIdParamsSchema = z.object({
  listingId: z.uuid(),
});

export const listingCancelBodySchema = z
  .object({
    reason: z.string().min(1).max(500),
  })
  .strict();
