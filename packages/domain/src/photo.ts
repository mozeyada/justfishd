// V-PHOTO upload bounds (D-07, decided 18 November 2026): JPEG/PNG/WebP up to
// 10 MB; server-side resize to 1600 px longest edge at JPEG quality 80 with
// EXIF/GPS stripped; reject HEIC and images under 400 px longest edge.
export const PHOTO_MAX_BYTES = 10_000_000;
export const PHOTO_MIN_EDGE_PX = 400;
export const PHOTO_RESIZE_MAX_EDGE_PX = 1600;
export const PHOTO_JPEG_QUALITY = 80;
export const PHOTO_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
// Signed-URL lifetime and browser cache for served photos (V-PHOTO, D-07).
export const PHOTO_SIGNED_URL_TTL_SECONDS = 900;
export const PHOTO_CACHE_MAX_AGE_SECONDS = 300;
export type PhotoMimeType = (typeof PHOTO_MIME_TYPES)[number];

export function isAllowedPhotoMime(mime: string): mime is PhotoMimeType {
  return (PHOTO_MIME_TYPES as readonly string[]).includes(mime);
}

export function isPhotoTooSmall(width: number, height: number): boolean {
  return Math.max(width, height) < PHOTO_MIN_EDGE_PX;
}
