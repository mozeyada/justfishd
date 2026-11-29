import { describe, expect, it } from 'vitest';

import {
  LISTING_STATUSES,
  PHOTO_MAX_BYTES,
  PHOTO_MIME_TYPES,
  canTransitionListing,
  isAllowedPhotoMime,
} from '../src/index.js';
import type { ListingStatus } from '../src/index.js';

describe('canTransitionListing', () => {
  it.each([
    ['draft', 'published', true],
    ['draft', 'cancelled', true],
    ['draft', 'closed', false],
    ['draft', 'draft', false],
    ['published', 'closed', true],
    ['published', 'cancelled', true],
    ['published', 'draft', false],
    ['published', 'published', false],
    ['closed', 'published', false],
    ['closed', 'cancelled', false],
    ['closed', 'draft', false],
    ['cancelled', 'published', false],
    ['cancelled', 'closed', false],
    ['cancelled', 'draft', false],
  ] as Array<[ListingStatus, ListingStatus, boolean]>)(
    'transition %s -> %s is %s',
    (from, to, allowed) => {
      expect(canTransitionListing(from, to)).toBe(allowed);
    },
  );

  it('covers every status pair without self-loops', () => {
    for (const from of LISTING_STATUSES) {
      for (const to of LISTING_STATUSES) {
        if (from === to) {
          expect(canTransitionListing(from, to)).toBe(false);
        }
      }
    }
  });
});

describe('photo upload bounds (V-PHOTO)', () => {
  it('accepts jpeg, png and webp only', () => {
    expect(PHOTO_MIME_TYPES).toEqual(['image/jpeg', 'image/png', 'image/webp']);
    expect(isAllowedPhotoMime('image/jpeg')).toBe(true);
    expect(isAllowedPhotoMime('image/png')).toBe(true);
    expect(isAllowedPhotoMime('image/webp')).toBe(true);
    expect(isAllowedPhotoMime('image/heic')).toBe(false);
    expect(isAllowedPhotoMime('application/pdf')).toBe(false);
  });

  it('caps uploads at 10 MB', () => {
    expect(PHOTO_MAX_BYTES).toBe(10_000_000);
  });
});
