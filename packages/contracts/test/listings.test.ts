import { describe, expect, it } from 'vitest';

import {
  listingBodySchema,
  listingCancelBodySchema,
  listingStatusSchema,
  publicListingListQuerySchema,
  sellerListingListQuerySchema,
} from '../src/schemas/listings.js';

const UUID = '11111111-1111-4111-8111-111111111111';

const validBody = {
  vesselId: UUID,
  speciesId: UUID,
  pickupPointId: UUID,
  totalGrams: 500,
  minGrams: 100,
  pricePerKgCents: 3000,
  caughtAt: '2026-11-29T04:00:00.000Z',
  method: 'line',
  port: null,
  area: 'Moreton Bay',
  sizeNote: null,
  photoKey: 'listings/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.jpg',
  pickupWindowStart: '2026-11-30T04:00:00.000Z',
  pickupWindowEnd: '2026-11-30T08:00:00.000Z',
};

describe('listingStatusSchema', () => {
  it.each(['draft', 'published', 'closed', 'cancelled'] as const)('accepts %s', (status) => {
    expect(listingStatusSchema.safeParse(status).success).toBe(true);
  });

  it('rejects an unknown status', () => {
    expect(listingStatusSchema.safeParse('sold').success).toBe(false);
  });
});

describe('listingBodySchema', () => {
  it('accepts a valid listing body', () => {
    expect(listingBodySchema.safeParse(validBody).success).toBe(true);
  });

  it.each([
    { ...validBody, totalGrams: 50 },
    { ...validBody, totalGrams: 150 },
    { ...validBody, minGrams: 250 },
    { ...validBody, totalGrams: 100, minGrams: 200 },
    { ...validBody, pricePerKgCents: 0 },
    { ...validBody, pricePerKgCents: 100_000_001 },
    { ...validBody, pricePerKgCents: 1.5 },
    { ...validBody, caughtAt: '2030-01-01T00:00:00.000Z' },
    { ...validBody, area: '' },
    { ...validBody, area: 'x'.repeat(121) },
    { ...validBody, port: '' },
    { ...validBody, sizeNote: 'x'.repeat(61) },
    { ...validBody, photoKey: '' },
    { ...validBody, photoKey: 'x'.repeat(201) },
    { ...validBody, photoKey: 'listings/abc.jpg' },
    { ...validBody, photoKey: 'seller-docs/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.jpg' },
    { ...validBody, photoKey: 'listings/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.png' },
    {
      ...validBody,
      pickupWindowStart: '2026-11-30T08:00:00.000Z',
      pickupWindowEnd: '2026-11-30T04:00:00.000Z',
    },
    {
      ...validBody,
      pickupWindowStart: '2026-11-30T08:00:00.000Z',
      pickupWindowEnd: '2026-11-30T08:00:00.000Z',
    },
    { ...validBody, method: 'spear' },
  ])('rejects an invalid listing body: %j', (candidate) => {
    expect(listingBodySchema.safeParse(candidate).success).toBe(false);
  });

  it('rejects is_share from clients (pilot-excluded)', () => {
    expect(listingBodySchema.safeParse({ ...validBody, isShare: true }).success).toBe(false);
  });

  it('defaults nullable display fields to null', () => {
    const parsed = listingBodySchema.parse(validBody);
    expect(parsed.port).toBeNull();
    expect(parsed.sizeNote).toBeNull();
  });
});

describe('sellerListingListQuerySchema', () => {
  it('defaults limit to 20 and coerces query strings', () => {
    expect(sellerListingListQuerySchema.parse({}).limit).toBe(20);
    expect(sellerListingListQuerySchema.parse({ limit: '5' }).limit).toBe(5);
  });

  it.each([{ limit: 0 }, { limit: 51 }, { cursor: 'x'.repeat(201) }, { status: 'sold' }])(
    'rejects invalid query: %j',
    (candidate) => {
      expect(sellerListingListQuerySchema.safeParse(candidate).success).toBe(false);
    },
  );
});

describe('publicListingListQuerySchema', () => {
  it('defaults limit to 20 and accepts a cursor', () => {
    expect(publicListingListQuerySchema.parse({}).limit).toBe(20);
    expect(publicListingListQuerySchema.parse({ cursor: 'abc' }).cursor).toBe('abc');
  });

  it('never accepts a status filter', () => {
    expect(publicListingListQuerySchema.safeParse({ status: 'draft' }).success).toBe(false);
  });
});

describe('listingCancelBodySchema', () => {
  it('requires a reason within bounds', () => {
    expect(listingCancelBodySchema.safeParse({ reason: 'weather' }).success).toBe(true);
    expect(listingCancelBodySchema.safeParse({ reason: '' }).success).toBe(false);
    expect(listingCancelBodySchema.safeParse({ reason: 'x'.repeat(501) }).success).toBe(false);
  });
});
