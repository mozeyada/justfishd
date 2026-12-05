import { z } from 'zod';

// Value list mirrors @justfishd/domain (TECH-DESIGN §5).
export const PICKUP_POINT_STATUS_VALUES = ['proposed', 'approved', 'inactive'] as const;

export const pickupPointStatusSchema = z.enum(PICKUP_POINT_STATUS_VALUES);

export type PickupPointStatusDto = z.infer<typeof pickupPointStatusSchema>;

// Public catalogue: buyers see approved points only, with the address text
// the seller proposed (TECH-DESIGN §6.2 catalogue rows).
export const pickupPointPublicSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  address: z.string(),
});

export type PickupPointPublic = z.infer<typeof pickupPointPublicSchema>;

export const pickupPointPublicListResponseSchema = z.object({
  points: z.array(pickupPointPublicSchema),
});

export type PickupPointPublicListResponse = z.infer<typeof pickupPointPublicListResponseSchema>;

export const sellerPickupPointProposalBodySchema = z
  .object({
    name: z.string().min(1).max(120),
    address: z.string().min(1).max(240),
  })
  .strict();

export type SellerPickupPointProposalBody = z.infer<typeof sellerPickupPointProposalBodySchema>;

// Seller view of their own proposals and linked points; permission evidence
// stays founder-internal.
export const sellerPickupPointSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  address: z.string(),
  status: pickupPointStatusSchema,
  createdAt: z.iso.datetime(),
});

export type SellerPickupPoint = z.infer<typeof sellerPickupPointSchema>;

export const sellerPickupPointListResponseSchema = z.object({
  points: z.array(sellerPickupPointSchema),
});

export type SellerPickupPointListResponse = z.infer<typeof sellerPickupPointListResponseSchema>;

export const pickupPointSummarySchema = z.object({
  id: z.uuid(),
  name: z.string(),
  address: z.string(),
  status: pickupPointStatusSchema,
  proposedBySellerAccountId: z.uuid(),
  permissionEvidence: z.string().nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

export type PickupPointSummary = z.infer<typeof pickupPointSummarySchema>;

export const pickupPointListQuerySchema = z.object({
  status: pickupPointStatusSchema.optional(),
  cursor: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export type PickupPointListQuery = z.infer<typeof pickupPointListQuerySchema>;

export const pickupPointListResponseSchema = z.object({
  points: z.array(pickupPointSummarySchema),
  nextCursor: z.string().nullable(),
});

export type PickupPointListResponse = z.infer<typeof pickupPointListResponseSchema>;

export const pickupPointLinkedSellerSchema = z.object({
  sellerAccountId: z.uuid(),
  displayName: z.string(),
  permissionConfirmedAt: z.iso.datetime(),
  confirmedBy: z.string(),
  evidenceNote: z.string().nullable(),
});

export type PickupPointLinkedSeller = z.infer<typeof pickupPointLinkedSellerSchema>;

export const pickupPointDetailSchema = pickupPointSummarySchema.extend({
  linkedSellers: z.array(pickupPointLinkedSellerSchema),
});

export type PickupPointDetail = z.infer<typeof pickupPointDetailSchema>;

export const pickupPointIdParamsSchema = z.object({
  pickupPointId: z.uuid(),
});

export const pickupPointApproveBodySchema = z
  .object({
    permissionEvidence: z.string().min(1).max(1000),
  })
  .strict();

export const pickupPointDeactivateBodySchema = z
  .object({
    reason: z.string().min(1).max(500).optional(),
  })
  .strict();

export const pickupPointLinkBodySchema = z
  .object({
    sellerAccountId: z.uuid(),
    evidenceNote: z.string().min(1).max(1000),
  })
  .strict();
