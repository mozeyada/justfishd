import { z } from 'zod';

import { sellerDocumentKindSchema } from './admin-sellers.js';

// Value lists mirror @justfishd/domain (TB.5).
export const PUBLISH_BLOCKER_CODE_VALUES = [
  'seller_not_approved',
  'document_missing',
  'document_expired',
  'species_not_permitted',
  'pickup_point_not_approved',
  'pickup_point_not_linked',
] as const;

export const publishBlockerCodeSchema = z.enum(PUBLISH_BLOCKER_CODE_VALUES);

export type PublishBlockerCodeDto = z.infer<typeof publishBlockerCodeSchema>;

export const DOCUMENT_EXPIRY_STATUS_VALUES = ['valid', 'expiring', 'expired'] as const;

export const documentExpiryStatusSchema = z.enum(DOCUMENT_EXPIRY_STATUS_VALUES);

export type DocumentExpiryStatusDto = z.infer<typeof documentExpiryStatusSchema>;

export const publishBlockerDetailSchema = z.object({
  code: publishBlockerCodeSchema,
  kind: sellerDocumentKindSchema.nullable(),
});

export type PublishBlockerDetail = z.infer<typeof publishBlockerDetailSchema>;

export const sellerDocumentStatusSchema = z.object({
  kind: sellerDocumentKindSchema,
  validUntil: z.iso.datetime(),
  status: documentExpiryStatusSchema,
});

export type SellerDocumentStatus = z.infer<typeof sellerDocumentStatusSchema>;

// Expiry-alert surface for the seller app (TB.5): publish blockers plus the
// per-document expiry classification (30-day alert window, ROADMAP jobs
// table). The daily email job arrives with the notification outbox.
export const sellerEligibilityResponseSchema = z.object({
  sellerApproved: z.boolean(),
  publishAllowed: z.boolean(),
  blockers: z.array(publishBlockerDetailSchema),
  documents: z.array(sellerDocumentStatusSchema),
});

export type SellerEligibilityResponse = z.infer<typeof sellerEligibilityResponseSchema>;

// Seller document upload bounds mirror @justfishd/domain (ROADMAP §7: PDF,
// JPG, PNG, max 10 MB, private bucket).
export const DOCUMENT_MIME_TYPE_VALUES = ['application/pdf', 'image/jpeg', 'image/png'] as const;

export const documentMimeTypeSchema = z.enum(DOCUMENT_MIME_TYPE_VALUES);

export type DocumentMimeTypeDto = z.infer<typeof documentMimeTypeSchema>;

// Raw-body upload response (two-step submission: upload, then record the
// document with kind/valid_until). The checksum is sha256 hex.
export const documentUploadResponseSchema = z.object({
  key: z.string().min(1).max(200),
  mime: documentMimeTypeSchema,
  sizeBytes: z.number().int().min(0),
  checksum: z.string().regex(/^[0-9a-f]{64}$/),
});

export type DocumentUploadResponse = z.infer<typeof documentUploadResponseSchema>;

// Object keys are random per upload, so this prefix check only guards against
// re-registering listing photos (or other sellers' keys) as documents; the
// founder still reviews the document visually. The key must be the exact v4
// UUID shape the upload route generates (A-10: server-issued keys only);
// mime/sizeBytes/checksum echo the upload response because the record row
// stores them NOT NULL, and the service re-verifies them against the stored
// object before recording.
export const sellerDocumentRecordBodySchema = z
  .object({
    storageKey: z
      .string()
      .regex(
        /^seller-docs\/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(pdf|jpg|png)$/,
      ),
    kind: sellerDocumentKindSchema,
    mime: documentMimeTypeSchema,
    sizeBytes: z.number().int().min(0),
    checksum: z.string().regex(/^[0-9a-f]{64}$/),
    validUntil: z.iso.datetime(),
  })
  .strict();

export type SellerDocumentRecordBody = z.infer<typeof sellerDocumentRecordBodySchema>;

export const sellerDocumentRecordResponseSchema = z.object({
  id: z.uuid(),
  kind: sellerDocumentKindSchema,
  mime: z.string().max(100),
  sizeBytes: z.number().int().min(0),
  validUntil: z.iso.datetime(),
  createdAt: z.iso.datetime(),
});

export type SellerDocumentRecordResponse = z.infer<typeof sellerDocumentRecordResponseSchema>;

export const sellerDocumentListResponseSchema = z.object({
  documents: z.array(sellerDocumentRecordResponseSchema),
});

export type SellerDocumentListResponse = z.infer<typeof sellerDocumentListResponseSchema>;
