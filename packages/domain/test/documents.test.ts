import { describe, expect, it } from 'vitest';

import {
  DOCUMENT_MAX_BYTES,
  DOCUMENT_MIME_TYPES,
  isAllowedDocumentMime,
  isDocumentExpired,
} from '../src/documents.js';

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

describe('document upload bounds', () => {
  it('accepts pdf, jpeg and png only', () => {
    expect(DOCUMENT_MIME_TYPES).toEqual(['application/pdf', 'image/jpeg', 'image/png']);
    expect(isAllowedDocumentMime('application/pdf')).toBe(true);
    expect(isAllowedDocumentMime('image/jpeg')).toBe(true);
    expect(isAllowedDocumentMime('image/png')).toBe(true);
    expect(isAllowedDocumentMime('image/webp')).toBe(false);
    expect(isAllowedDocumentMime('image/heic')).toBe(false);
  });

  it('caps uploads at 10 MB', () => {
    expect(DOCUMENT_MAX_BYTES).toBe(10_000_000);
  });
});
