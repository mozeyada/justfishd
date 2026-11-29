export const SELLER_DOCUMENT_KINDS = [
  'fishing_authority',
  'fisher_licence',
  'safe_food_accreditation',
  'pickup_permission',
] as const;
export type SellerDocumentKind = (typeof SELLER_DOCUMENT_KINDS)[number];

// A document is valid at the valid_until instant itself and expires only after it.
export function isDocumentExpired(validUntil: Date, now: Date): boolean {
  return now.getTime() > validUntil.getTime();
}

// Seller document upload bounds (ROADMAP §7: PDF/JPG/PNG, max 10 MB, sniff
// content type; private bucket, short-lived signed URLs).
export const DOCUMENT_MAX_BYTES = 10_000_000;
export const DOCUMENT_MIME_TYPES = ['application/pdf', 'image/jpeg', 'image/png'] as const;
export type DocumentMimeType = (typeof DOCUMENT_MIME_TYPES)[number];

export function isAllowedDocumentMime(mime: string): mime is DocumentMimeType {
  return (DOCUMENT_MIME_TYPES as readonly string[]).includes(mime);
}
