import { z } from 'zod';

// Value list mirrors @justfishd/domain (V-PHOTO, D-07).
export const PHOTO_MIME_TYPE_VALUES = ['image/jpeg', 'image/png', 'image/webp'] as const;

export const photoMimeTypeSchema = z.enum(PHOTO_MIME_TYPE_VALUES);

export type PhotoMimeTypeDto = z.infer<typeof photoMimeTypeSchema>;

// Photo upload response (TB.4). The upload route accepts a raw body with the
// image Content-Type (no multipart dependency); private signed-URL serving
// arrives with TB.7.
export const photoUploadResponseSchema = z.object({
  key: z.string().min(1).max(200),
  mime: photoMimeTypeSchema,
  sizeBytes: z.number().int().min(0),
});

export type PhotoUploadResponse = z.infer<typeof photoUploadResponseSchema>;
