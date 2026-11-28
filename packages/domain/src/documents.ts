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
