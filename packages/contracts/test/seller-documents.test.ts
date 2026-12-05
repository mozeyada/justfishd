import { describe, expect, it } from 'vitest';

import {
  PUBLISH_BLOCKER_CODE_VALUES,
  documentUploadResponseSchema,
  sellerDocumentListResponseSchema,
  sellerDocumentRecordBodySchema,
  sellerDocumentRecordResponseSchema,
  sellerEligibilityResponseSchema,
  speciesAdminSchema,
  speciesUpsertBodySchema,
} from '../src/index.js';

const UUID = '11111111-1111-4111-8111-111111111111';

describe('sellerEligibilityResponseSchema', () => {
  it('accepts an eligible seller with document statuses', () => {
    expect(
      sellerEligibilityResponseSchema.safeParse({
        sellerApproved: true,
        publishAllowed: true,
        blockers: [],
        documents: [
          {
            kind: 'fishing_authority',
            validUntil: '2027-06-01T00:00:00.000Z',
            status: 'valid',
          },
        ],
      }).success,
    ).toBe(true);
  });

  it('accepts blockers with an optional document kind', () => {
    expect(
      sellerEligibilityResponseSchema.safeParse({
        sellerApproved: false,
        publishAllowed: false,
        blockers: [
          { code: 'seller_not_approved', kind: null },
          { code: 'document_expired', kind: 'fisher_licence' },
        ],
        documents: [],
      }).success,
    ).toBe(true);
  });

  it('rejects an unknown blocker code', () => {
    expect(
      sellerEligibilityResponseSchema.safeParse({
        sellerApproved: true,
        publishAllowed: false,
        blockers: [{ code: 'no_boat', kind: null }],
        documents: [],
      }).success,
    ).toBe(false);
  });

  it('covers the domain blocker value list', () => {
    expect(PUBLISH_BLOCKER_CODE_VALUES).toEqual([
      'seller_not_approved',
      'document_missing',
      'document_expired',
      'species_not_permitted',
      'pickup_point_not_approved',
      'pickup_point_not_linked',
    ]);
  });
});

describe('documentUploadResponseSchema', () => {
  it('accepts a sha256 checksum', () => {
    expect(
      documentUploadResponseSchema.safeParse({
        key: 'seller-docs/22222222-2222-4222-8222-222222222222.pdf',
        mime: 'application/pdf',
        sizeBytes: 1024,
        checksum: 'a'.repeat(64),
      }).success,
    ).toBe(true);
  });

  it('rejects a non-hex checksum', () => {
    expect(
      documentUploadResponseSchema.safeParse({
        key: 'seller-docs/22222222-2222-4222-8222-222222222222.pdf',
        mime: 'application/pdf',
        sizeBytes: 1024,
        checksum: 'z'.repeat(64),
      }).success,
    ).toBe(false);
  });

  it('rejects unsupported document mimes', () => {
    expect(
      documentUploadResponseSchema.safeParse({
        key: 'seller-docs/22222222-2222-4222-8222-222222222222.pdf',
        mime: 'image/webp',
        sizeBytes: 1024,
        checksum: 'a'.repeat(64),
      }).success,
    ).toBe(false);
  });
});

describe('sellerDocumentRecordBodySchema', () => {
  it('accepts a record body', () => {
    expect(
      sellerDocumentRecordBodySchema.safeParse({
        storageKey: 'seller-docs/22222222-2222-4222-8222-222222222222.jpg',
        kind: 'safe_food_accreditation',
        mime: 'image/jpeg',
        sizeBytes: 1024,
        checksum: 'a'.repeat(64),
        validUntil: '2027-06-01T00:00:00.000Z',
      }).success,
    ).toBe(true);
  });

  it('rejects keys outside the seller-docs prefix', () => {
    expect(
      sellerDocumentRecordBodySchema.safeParse({
        storageKey: 'listings/22222222-2222-4222-8222-222222222222.jpg',
        kind: 'fishing_authority',
        mime: 'image/jpeg',
        sizeBytes: 1024,
        checksum: 'a'.repeat(64),
        validUntil: '2027-06-01T00:00:00.000Z',
      }).success,
    ).toBe(false);
  });

  it('rejects keys that are not the v4 UUID shape the upload route issues (A-10)', () => {
    expect(
      sellerDocumentRecordBodySchema.safeParse({
        storageKey: 'seller-docs/aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa.pdf',
        kind: 'fishing_authority',
        mime: 'application/pdf',
        sizeBytes: 1024,
        checksum: 'a'.repeat(64),
        validUntil: '2027-06-01T00:00:00.000Z',
      }).success,
    ).toBe(false);
  });

  it('rejects a missing validUntil', () => {
    expect(
      sellerDocumentRecordBodySchema.safeParse({
        storageKey: 'seller-docs/22222222-2222-4222-8222-222222222222.pdf',
        kind: 'fishing_authority',
        mime: 'application/pdf',
        sizeBytes: 1024,
        checksum: 'a'.repeat(64),
      }).success,
    ).toBe(false);
  });

  it('rejects unknown keys (A-05)', () => {
    expect(
      sellerDocumentRecordBodySchema.safeParse({
        storageKey: 'seller-docs/22222222-2222-4222-8222-222222222222.pdf',
        kind: 'fishing_authority',
        mime: 'application/pdf',
        sizeBytes: 1024,
        checksum: 'a'.repeat(64),
        validUntil: '2027-06-01T00:00:00.000Z',
        approvedBy: 'someone',
      }).success,
    ).toBe(false);
  });

  it('rejects upload metadata that does not echo the upload response', () => {
    expect(
      sellerDocumentRecordBodySchema.safeParse({
        storageKey: 'seller-docs/22222222-2222-4222-8222-222222222222.pdf',
        kind: 'fishing_authority',
        mime: 'image/webp',
        sizeBytes: 1024,
        checksum: 'a'.repeat(64),
        validUntil: '2027-06-01T00:00:00.000Z',
      }).success,
    ).toBe(false);
    expect(
      sellerDocumentRecordBodySchema.safeParse({
        storageKey: 'seller-docs/22222222-2222-4222-8222-222222222222.pdf',
        kind: 'fishing_authority',
        mime: 'application/pdf',
        sizeBytes: 1024,
        checksum: 'zz'.repeat(32),
        validUntil: '2027-06-01T00:00:00.000Z',
      }).success,
    ).toBe(false);
  });
});

describe('sellerDocumentRecordResponseSchema', () => {
  it('accepts a record response', () => {
    expect(
      sellerDocumentRecordResponseSchema.safeParse({
        id: UUID,
        kind: 'fisher_licence',
        mime: 'application/pdf',
        sizeBytes: 2048,
        validUntil: '2027-06-01T00:00:00.000Z',
        createdAt: '2026-11-29T12:00:00.000Z',
      }).success,
    ).toBe(true);
  });

  it('lists records', () => {
    expect(
      sellerDocumentListResponseSchema.safeParse({
        documents: [
          {
            id: UUID,
            kind: 'fisher_licence',
            mime: 'application/pdf',
            sizeBytes: 2048,
            validUntil: '2027-06-01T00:00:00.000Z',
            createdAt: '2026-11-29T12:00:00.000Z',
          },
        ],
      }).success,
    ).toBe(true);
  });
});

describe('species symbol (TB.5)', () => {
  it('accepts an admin species with a symbol', () => {
    expect(
      speciesAdminSchema.safeParse({
        id: UUID,
        name: 'Snapper',
        handlingNote: null,
        cookingTip: null,
        active: true,
        symbol: 'L1',
      }).success,
    ).toBe(true);
  });

  it('accepts a species without a symbol', () => {
    expect(
      speciesAdminSchema.safeParse({
        id: UUID,
        name: 'Snapper',
        handlingNote: null,
        cookingTip: null,
        active: true,
        symbol: null,
      }).success,
    ).toBe(true);
  });

  it('bounds the symbol length at 8', () => {
    expect(
      speciesUpsertBodySchema.safeParse({
        name: 'Snapper',
        active: true,
        symbol: 'L'.repeat(9),
      }).success,
    ).toBe(false);
  });

  it('defaults the upsert symbol to null', () => {
    const parsed = speciesUpsertBodySchema.parse({ name: 'Snapper', active: true });
    expect(parsed.symbol).toBeNull();
  });
});
