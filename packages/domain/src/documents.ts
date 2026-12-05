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

// Founder document review signs short-lived URLs; identity evidence is more
// sensitive than a listing photo, so the TTL is tighter than the photo one.
export const DOCUMENT_SIGNED_URL_TTL_SECONDS = 300;

const PDF_SIGNATURE = [0x25, 0x50, 0x44, 0x46]; // %PDF
const JPEG_SIGNATURE = [0xff, 0xd8, 0xff];
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function startsWith(bytes: Uint8Array, signature: number[]): boolean {
  if (bytes.byteLength < signature.length) {
    return false;
  }
  return signature.every((byte, index) => bytes[index] === byte);
}

// Content sniff (ROADMAP §7): the declared Content-Type alone is not
// evidence — the first bytes must match the format. Returns undefined when
// the content matches none of the allowed document formats.
export function sniffDocumentMime(bytes: Uint8Array): DocumentMimeType | undefined {
  if (startsWith(bytes, PDF_SIGNATURE)) {
    return 'application/pdf';
  }
  if (startsWith(bytes, JPEG_SIGNATURE)) {
    return 'image/jpeg';
  }
  if (startsWith(bytes, PNG_SIGNATURE)) {
    return 'image/png';
  }
  return undefined;
}
