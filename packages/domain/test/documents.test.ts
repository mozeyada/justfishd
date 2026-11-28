import { describe, expect, it } from 'vitest';

import { isDocumentExpired } from '../src/documents.js';

describe('isDocumentExpired', () => {
  const validUntil = new Date('2026-12-01T00:00:00.000Z');

  it('is not expired before valid_until', () => {
    expect(isDocumentExpired(validUntil, new Date('2026-11-30T23:59:59.999Z'))).toBe(false);
  });

  it('is not expired at the valid_until instant', () => {
    expect(isDocumentExpired(validUntil, validUntil)).toBe(false);
  });

  it('is expired after valid_until', () => {
    expect(isDocumentExpired(validUntil, new Date('2026-12-01T00:00:00.001Z'))).toBe(true);
  });
});
