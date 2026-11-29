import { describe, expect, it } from 'vitest';

import { PHOTO_MIN_EDGE_PX, isPhotoTooSmall } from '../src/photo.js';

describe('isPhotoTooSmall', () => {
  const cases = [
    { name: 'square below the minimum', width: 399, height: 399, tooSmall: true },
    { name: 'square exactly at the minimum', width: 400, height: 400, tooSmall: false },
    {
      name: 'one edge below with the longest at the minimum',
      width: 399,
      height: 400,
      tooSmall: false,
    },
    {
      name: 'one edge at the minimum with the other below',
      width: 400,
      height: 399,
      tooSmall: false,
    },
    { name: 'wide landscape', width: 800, height: 300, tooSmall: false },
    { name: 'tall portrait', width: 100, height: 500, tooSmall: false },
  ] as const;

  it.each(cases)('$name', ({ width, height, tooSmall }) => {
    expect(isPhotoTooSmall(width, height)).toBe(tooSmall);
  });

  it('compares the longest edge against the V-PHOTO minimum', () => {
    expect(PHOTO_MIN_EDGE_PX).toBe(400);
  });
});
