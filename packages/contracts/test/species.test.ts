import { describe, expect, it } from 'vitest';

import {
  speciesAdminSchema,
  speciesListResponseSchema,
  speciesSummarySchema,
  speciesUpsertBodySchema,
} from '../src/schemas/species.js';

const UUID = '11111111-1111-4111-8111-111111111111';

describe('speciesSummarySchema', () => {
  it('accepts a species with optional notes', () => {
    expect(
      speciesSummarySchema.safeParse({
        id: UUID,
        name: 'Coral Trout',
        handlingNote: 'Bleed and ice immediately',
        cookingTip: null,
      }).success,
    ).toBe(true);
  });

  it('rejects a species missing the name', () => {
    expect(speciesSummarySchema.safeParse({ id: UUID }).success).toBe(false);
  });
});

describe('speciesAdminSchema', () => {
  it('adds the active flag and symbol to the summary', () => {
    expect(
      speciesAdminSchema.safeParse({
        id: UUID,
        name: 'Coral Trout',
        handlingNote: null,
        cookingTip: null,
        active: true,
        symbol: null,
      }).success,
    ).toBe(true);
    expect(
      speciesAdminSchema.safeParse({
        id: UUID,
        name: 'Coral Trout',
        handlingNote: null,
        cookingTip: null,
      }).success,
    ).toBe(false);
  });
});

describe('speciesListResponseSchema', () => {
  it('accepts a list of species', () => {
    expect(
      speciesListResponseSchema.safeParse({
        species: [{ id: UUID, name: 'Coral Trout', handlingNote: null, cookingTip: null }],
      }).success,
    ).toBe(true);
  });
});

describe('speciesUpsertBodySchema', () => {
  it('accepts a name and active flag within bounds', () => {
    expect(speciesUpsertBodySchema.safeParse({ name: 'Coral Trout', active: true }).success).toBe(
      true,
    );
  });

  it('defaults the notes to null', () => {
    const parsed = speciesUpsertBodySchema.parse({ name: 'Coral Trout', active: true });
    expect(parsed.handlingNote).toBeNull();
    expect(parsed.cookingTip).toBeNull();
  });

  it.each([
    { name: '', active: true },
    { name: 'x'.repeat(121), active: true },
    { name: 'Coral Trout', active: true, handlingNote: 'x'.repeat(281) },
    { name: 'Coral Trout', active: true, cookingTip: 'x'.repeat(281) },
    { name: 'Coral Trout' },
  ])('rejects invalid species bodies: %j', (candidate) => {
    expect(speciesUpsertBodySchema.safeParse(candidate).success).toBe(false);
  });

  it('rejects unknown keys (A-05)', () => {
    expect(
      speciesUpsertBodySchema.safeParse({ name: 'Coral Trout', active: true, isShare: true })
        .success,
    ).toBe(false);
  });
});
