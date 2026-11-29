// V-PHOTO upload bounds (D-07, decided 18 November 2026): JPEG/PNG/WebP up to
// 10 MB. Pixel-size checks (min 400 px, HEIC rejection) and resize/serving
// arrive with TB.7; these bounds are the upload-side contract from TB.4.
export const PHOTO_MAX_BYTES = 10_000_000;
export const PHOTO_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export type PhotoMimeType = (typeof PHOTO_MIME_TYPES)[number];

export function isAllowedPhotoMime(mime: string): mime is PhotoMimeType {
  return (PHOTO_MIME_TYPES as readonly string[]).includes(mime);
}
