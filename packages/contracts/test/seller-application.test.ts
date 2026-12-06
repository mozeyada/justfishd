import { describe, expect, it } from 'vitest';

import { sellerApplicationBodySchema } from '../src/schemas/seller-application.js';
import { sellerProfileSchema } from '../src/schemas/seller-profile.js';

const validBody = {
  abn: '12345678901',
  legalName: 'Salty Sue Pty Ltd',
  displayName: 'Salty Sue',
  tradingName: null,
  boatName: 'The Herring',
  port: 'Manly',
  primaryMethod: 'net',
  bio: 'Third-generation fisher.',
};

describe('sellerApplicationBodySchema', () => {
  it('accepts a valid application body', () => {
    expect(sellerApplicationBodySchema.safeParse(validBody).success).toBe(true);
  });

  it.each([
    { ...validBody, abn: '1234567890' },
    { ...validBody, abn: '123456789012' },
    { ...validBody, abn: '12 345 678 901' },
    { ...validBody, abn: 'abcdefghijk' },
    { ...validBody, legalName: '' },
    { ...validBody, legalName: 'x'.repeat(121) },
    { ...validBody, displayName: '' },
    { ...validBody, primaryMethod: 'spear' },
  ])('rejects an invalid application body: %j', (candidate) => {
    expect(sellerApplicationBodySchema.safeParse(candidate).success).toBe(false);
  });

  it('rejects unknown keys (A-05)', () => {
    expect(sellerApplicationBodySchema.safeParse({ ...validBody, role: 'founder' }).success).toBe(
      false,
    );
  });
});

describe('seller application response (sellerProfileSchema shape)', () => {
  it('accepts the profile response for an application at any status', () => {
    expect(
      sellerProfileSchema.safeParse({
        ...validBody,
        cancelCutoffHours: 24,
        cancelPenaltyCents: 1000,
        status: 'draft',
      }).success,
    ).toBe(true);
  });
});
