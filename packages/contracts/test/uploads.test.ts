import { describe, expect, it } from 'vitest';

import { photoMimeTypeSchema, photoUploadResponseSchema } from '../src/schemas/uploads.js';

describe('photoMimeTypeSchema', () => {
  it.each(['image/jpeg', 'image/png', 'image/webp'] as const)('accepts %s', (mime) => {
    expect(photoMimeTypeSchema.safeParse(mime).success).toBe(true);
  });

  it('rejects HEIC and other types', () => {
    expect(photoMimeTypeSchema.safeParse('image/heic').success).toBe(false);
    expect(photoMimeTypeSchema.safeParse('application/pdf').success).toBe(false);
  });
});

describe('photoUploadResponseSchema', () => {
  it('accepts a key, allowed mime and byte size', () => {
    expect(
      photoUploadResponseSchema.safeParse({
        key: 'listings/abc.jpg',
        mime: 'image/jpeg',
        sizeBytes: 1_234_567,
      }).success,
    ).toBe(true);
  });

  it.each([
    { key: '', mime: 'image/jpeg', sizeBytes: 100 },
    { key: 'x'.repeat(201), mime: 'image/jpeg', sizeBytes: 100 },
    { key: 'listings/abc.jpg', mime: 'image/heic', sizeBytes: 100 },
    { key: 'listings/abc.jpg', mime: 'image/jpeg', sizeBytes: -1 },
    { key: 'listings/abc.jpg', mime: 'image/jpeg', sizeBytes: 1.5 },
  ])('rejects an invalid upload response: %j', (candidate) => {
    expect(photoUploadResponseSchema.safeParse(candidate).success).toBe(false);
  });
});
