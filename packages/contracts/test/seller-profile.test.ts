import { describe, expect, it } from 'vitest';

import { sellerProfileBodySchema, sellerProfileSchema } from '../src/schemas/seller-profile.js';

const validBody = {
  displayName: 'Salty Sue',
  tradingName: null,
  boatName: 'The Herring',
  port: 'Manly',
  primaryMethod: 'net',
  bio: 'Third-generation fisher.',
};

describe('sellerProfileBodySchema', () => {
  it('accepts a valid profile body', () => {
    expect(sellerProfileBodySchema.safeParse(validBody).success).toBe(true);
  });

  it.each([
    { ...validBody, displayName: '' },
    { ...validBody, displayName: 'x'.repeat(121) },
    { ...validBody, tradingName: '' },
    { ...validBody, tradingName: 'x'.repeat(121) },
    { ...validBody, boatName: 'x'.repeat(121) },
    { ...validBody, port: '' },
    { ...validBody, primaryMethod: 'spear' },
    { ...validBody, bio: 'x'.repeat(1001) },
  ])('rejects an invalid profile body: %j', (candidate) => {
    expect(sellerProfileBodySchema.safeParse(candidate).success).toBe(false);
  });

  it('rejects unknown keys (A-05)', () => {
    expect(sellerProfileBodySchema.safeParse({ ...validBody, role: 'founder' }).success).toBe(
      false,
    );
  });

  // F-1: the D-LC cancellation policy is founder-set and read-only for
  // sellers, so policy keys in a profile body are unknown keys.
  it('rejects seller policy changes in the profile body (F-1)', () => {
    expect(
      sellerProfileBodySchema.safeParse({
        ...validBody,
        cancelCutoffHours: 24,
        cancelPenaltyCents: 2500,
      }).success,
    ).toBe(false);
  });
});

describe('sellerProfileSchema', () => {
  it('extends the body with founder-verified identity, policy and status', () => {
    expect(
      sellerProfileSchema.safeParse({
        ...validBody,
        cancelCutoffHours: 24,
        cancelPenaltyCents: 2500,
        abn: '12 345 678 901',
        legalName: 'Salty Sue Pty Ltd',
        status: 'approved',
      }).success,
    ).toBe(true);
  });

  it('rejects the profile without the legal name', () => {
    expect(
      sellerProfileSchema.safeParse({ ...validBody, abn: '12 345 678 901', status: 'approved' })
        .success,
    ).toBe(false);
  });
});
