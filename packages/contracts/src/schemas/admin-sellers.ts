import { z } from 'zod';

// Value lists mirror @justfishd/domain (TECH-DESIGN §5: API-visible enums are
// mirrored in contracts; the DB schema keeps its own literal tuples).
export const SELLER_STATUS_VALUES = ['draft', 'pending', 'approved', 'rejected', 'paused'] as const;
export const SELLER_PRIMARY_METHOD_VALUES = ['line', 'net', 'other'] as const;
export const SELLER_DOCUMENT_KIND_VALUES = [
  'fishing_authority',
  'fisher_licence',
  'safe_food_accreditation',
  'pickup_permission',
] as const;

export const sellerStatusSchema = z.enum(SELLER_STATUS_VALUES);
export const sellerPrimaryMethodSchema = z.enum(SELLER_PRIMARY_METHOD_VALUES);
export const sellerDocumentKindSchema = z.enum(SELLER_DOCUMENT_KIND_VALUES);

export type SellerStatusDto = z.infer<typeof sellerStatusSchema>;
export type SellerPrimaryMethodDto = z.infer<typeof sellerPrimaryMethodSchema>;
export type SellerDocumentKindDto = z.infer<typeof sellerDocumentKindSchema>;

export const sellerDocumentSummarySchema = z.object({
  id: z.uuid(),
  kind: sellerDocumentKindSchema,
  mime: z.string(),
  validUntil: z.iso.datetime(),
  expired: z.boolean(),
});

export type SellerDocumentSummary = z.infer<typeof sellerDocumentSummarySchema>;

// cancelPenaltyCents is an integer JSON number (≤ 5000 by D-LC bounds), not
// a bigint: JSON cannot carry bigint values.
export const sellerSummarySchema = z.object({
  id: z.uuid(),
  abn: z.string(),
  legalName: z.string(),
  tradingName: z.string().nullable(),
  displayName: z.string(),
  boatName: z.string().nullable(),
  port: z.string().nullable(),
  primaryMethod: sellerPrimaryMethodSchema,
  status: sellerStatusSchema,
  cancelCutoffHours: z.number().int().min(0).max(72),
  cancelPenaltyCents: z.number().int().min(0).max(5000),
  createdAt: z.iso.datetime(),
});

export type SellerSummary = z.infer<typeof sellerSummarySchema>;

export const sellerDetailSchema = sellerSummarySchema.extend({
  bio: z.string().nullable(),
  stripeAccountId: z.string().nullable(),
  payoutEnabled: z.boolean(),
  approvedAt: z.iso.datetime().nullable(),
  approvedBy: z.string().nullable(),
  documents: z.array(sellerDocumentSummarySchema),
});

export type SellerDetail = z.infer<typeof sellerDetailSchema>;

export const sellerListQuerySchema = z.object({
  status: sellerStatusSchema.optional(),
  cursor: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export type SellerListQuery = z.infer<typeof sellerListQuerySchema>;

export const sellerListResponseSchema = z.object({
  sellers: z.array(sellerSummarySchema),
  nextCursor: z.string().nullable(),
});

export type SellerListResponse = z.infer<typeof sellerListResponseSchema>;

export const sellerIdParamsSchema = z.object({
  sellerId: z.uuid(),
});

// Founder document review (audit Medium 2b): view one uploaded identity
// document of a seller. The route 302s to a short-lived signed URL; no
// response body schema (errors reuse the standard envelope).
export const sellerDocumentViewParamsSchema = z.object({
  sellerId: z.uuid(),
  documentId: z.uuid(),
});

export const sellerRejectBodySchema = z
  .object({
    reason: z.string().min(1).max(500),
  })
  .strict();

export const sellerPauseBodySchema = z
  .object({
    reason: z.string().min(1).max(500).optional(),
  })
  .strict();

// Founder-only D-LC cancellation-policy override (F-1): sellers see the
// policy read-only; founders change it within the locked bounds (0–72 h,
// A$0–A$50), audited, applying to future orders only. cancelPenaltyCents is
// an integer JSON number, not a bigint: JSON cannot carry bigint values.
export const sellerCancellationPolicyBodySchema = z
  .object({
    cancelCutoffHours: z.number().int().min(0).max(72),
    cancelPenaltyCents: z.number().int().min(0).max(5000),
  })
  .strict();

export type SellerCancellationPolicyBody = z.infer<typeof sellerCancellationPolicyBodySchema>;
