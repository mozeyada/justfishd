import { describe, expect, it } from 'vitest';

import { generateRequestId, isValidRequestId } from '../src/lib/request-id.js';

describe('isValidRequestId', () => {
  it.each([
    ['12345678', true],
    ['test-request-123', true],
    ['ABCDEFGH', true],
    ['a'.repeat(64), true],
    ['', false],
    ['1234567', false],
    ['a'.repeat(65), false],
    ['bad!!id', false],
    ['with space', false],
    ['ümlaut-id', false],
  ])('returns %s for %j', (candidate, expected) => {
    expect(isValidRequestId(candidate)).toBe(expected);
  });
});

describe('generateRequestId', () => {
  it('generates a valid request id', () => {
    expect(isValidRequestId(generateRequestId())).toBe(true);
  });

  it('generates unique ids', () => {
    expect(generateRequestId()).not.toBe(generateRequestId());
  });
});
