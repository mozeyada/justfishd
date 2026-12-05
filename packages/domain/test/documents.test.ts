import { describe, expect, it } from 'vitest';

import {
  DOCUMENT_MAX_BYTES,
  DOCUMENT_MIME_TYPES,
  DOCUMENT_SIGNED_URL_TTL_SECONDS,
  isAllowedDocumentMime,
  isDocumentExpired,
  sniffDocumentMime,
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

  it('signs document-view urls for five minutes only', () => {
    expect(DOCUMENT_SIGNED_URL_TTL_SECONDS).toBe(300);
  });
});

describe('sniffDocumentMime', () => {
  const pdf = () => Uint8Array.from(Buffer.from('%PDF-1.4\nrest of file'));
  const jpeg = () => Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
  const png = () => Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);

  it('identifies each allowed format from its magic bytes', () => {
    expect(sniffDocumentMime(pdf())).toBe('application/pdf');
    expect(sniffDocumentMime(jpeg())).toBe('image/jpeg');
    expect(sniffDocumentMime(png())).toBe('image/png');
  });

  it('ignores the declared type and reads the bytes', () => {
    expect(sniffDocumentMime(png())).toBe('image/png');
    expect(sniffDocumentMime(pdf())).toBe('application/pdf');
  });

  it('returns undefined for unknown or truncated content', () => {
    expect(sniffDocumentMime(Uint8Array.from(Buffer.from('MZ\x90\x00')))).toBeUndefined();
    expect(sniffDocumentMime(Uint8Array.from(Buffer.from('GIF89a')))).toBeUndefined();
    expect(sniffDocumentMime(new Uint8Array(0))).toBeUndefined();
    expect(sniffDocumentMime(Uint8Array.from([0xff, 0xd8]))).toBeUndefined();
    expect(sniffDocumentMime(Uint8Array.from(Buffer.from('%PD')))).toBeUndefined();
  });
});
