import { describe, expect, it } from 'vitest';

import {
  EXPIRY_ALERT_DAYS,
  REQUIRED_PUBLISH_DOCUMENT_KINDS,
  classifyDocumentExpiry,
  evaluatePublishEligibility,
  evaluateSellerDocumentReadiness,
} from '../src/publish-eligibility.js';
import type { PublishEligibilityInput } from '../src/publish-eligibility.js';

const NOW = new Date('2026-11-29T12:00:00.000Z');

function input(overrides: Partial<PublishEligibilityInput> = {}): PublishEligibilityInput {
  return {
    sellerStatus: 'approved',
    documents: [
      { kind: 'fishing_authority', validUntil: new Date('2027-06-01T00:00:00.000Z') },
      { kind: 'fisher_licence', validUntil: new Date('2027-06-01T00:00:00.000Z') },
      { kind: 'safe_food_accreditation', validUntil: new Date('2027-06-01T00:00:00.000Z') },
    ],
    vesselSymbols: ['L1'],
    speciesSymbol: 'L1',
    pickupPointStatus: 'approved',
    pickupPointLinked: true,
    now: NOW,
    ...overrides,
  };
}

describe('evaluatePublishEligibility', () => {
  it('allows an approved seller with current documents, permitted species and approved point', () => {
    expect(evaluatePublishEligibility(input())).toEqual({ allowed: true, blockers: [] });
  });

  it('blocks a seller whose account is not approved', () => {
    const result = evaluatePublishEligibility(input({ sellerStatus: 'paused' }));
    expect(result.allowed).toBe(false);
    expect(result.blockers).toEqual([{ code: 'seller_not_approved' }]);
  });

  it('blocks on each missing required document kind', () => {
    const result = evaluatePublishEligibility(input({ documents: [] }));
    expect(result.allowed).toBe(false);
    expect(result.blockers).toEqual(
      REQUIRED_PUBLISH_DOCUMENT_KINDS.map((kind) => ({ code: 'document_missing', kind })),
    );
  });

  it('treats an expired document of a required kind as expired, not missing', () => {
    const result = evaluatePublishEligibility(
      input({
        documents: [
          { kind: 'fishing_authority', validUntil: new Date('2026-11-01T00:00:00.000Z') },
          { kind: 'fisher_licence', validUntil: new Date('2027-06-01T00:00:00.000Z') },
          { kind: 'safe_food_accreditation', validUntil: new Date('2027-06-01T00:00:00.000Z') },
        ],
      }),
    );
    expect(result.blockers).toEqual([{ code: 'document_expired', kind: 'fishing_authority' }]);
  });

  it('counts a document valid exactly at the valid_until instant', () => {
    const result = evaluatePublishEligibility(
      input({
        documents: [
          { kind: 'fishing_authority', validUntil: NOW },
          { kind: 'fisher_licence', validUntil: new Date('2027-06-01T00:00:00.000Z') },
          { kind: 'safe_food_accreditation', validUntil: new Date('2027-06-01T00:00:00.000Z') },
        ],
      }),
    );
    expect(result.allowed).toBe(true);
  });

  it('ignores pickup_permission documents entirely', () => {
    const result = evaluatePublishEligibility(
      input({
        documents: [
          { kind: 'pickup_permission', validUntil: new Date('2027-06-01T00:00:00.000Z') },
        ],
      }),
    );
    expect(result.blockers).toContainEqual({ code: 'document_missing', kind: 'fishing_authority' });
    expect(result.blockers.some((blocker) => blocker.kind === 'pickup_permission')).toBe(false);
  });

  it('blocks a species without a recorded symbol', () => {
    const result = evaluatePublishEligibility(input({ speciesSymbol: null }));
    expect(result.blockers).toContainEqual({ code: 'species_not_permitted' });
  });

  it('blocks a species whose symbol is not on the vessel', () => {
    const result = evaluatePublishEligibility(input({ speciesSymbol: 'N11' }));
    expect(result.blockers).toContainEqual({ code: 'species_not_permitted' });
  });

  it('blocks a pickup point that is not approved', () => {
    const proposed = evaluatePublishEligibility(input({ pickupPointStatus: 'proposed' }));
    expect(proposed.blockers).toContainEqual({ code: 'pickup_point_not_approved' });

    const inactive = evaluatePublishEligibility(input({ pickupPointStatus: 'inactive' }));
    expect(inactive.blockers).toContainEqual({ code: 'pickup_point_not_approved' });
  });

  it('blocks a pickup point that is not linked to the seller', () => {
    const result = evaluatePublishEligibility(input({ pickupPointLinked: false }));
    expect(result.blockers).toContainEqual({ code: 'pickup_point_not_linked' });
  });

  it('collects every blocker in one result', () => {
    const result = evaluatePublishEligibility(
      input({
        sellerStatus: 'pending',
        documents: [],
        speciesSymbol: null,
        pickupPointStatus: 'proposed',
        pickupPointLinked: false,
      }),
    );
    expect(result.allowed).toBe(false);
    expect(result.blockers).toEqual([
      { code: 'seller_not_approved' },
      { code: 'document_missing', kind: 'fishing_authority' },
      { code: 'document_missing', kind: 'fisher_licence' },
      { code: 'document_missing', kind: 'safe_food_accreditation' },
      { code: 'species_not_permitted' },
      { code: 'pickup_point_not_linked' },
      { code: 'pickup_point_not_approved' },
    ]);
  });
});

describe('evaluateSellerDocumentReadiness', () => {
  it('allows an approved seller with current required documents', () => {
    expect(evaluateSellerDocumentReadiness(input())).toEqual({ allowed: true, blockers: [] });
  });

  it('blocks an unapproved seller before document checks', () => {
    const result = evaluateSellerDocumentReadiness(input({ sellerStatus: 'pending' }));
    expect(result.blockers).toEqual([{ code: 'seller_not_approved' }]);
  });

  it('blocks each missing required kind in a stable order', () => {
    const result = evaluateSellerDocumentReadiness(input({ documents: [] }));
    expect(result.blockers).toEqual(
      REQUIRED_PUBLISH_DOCUMENT_KINDS.map((kind) => ({ code: 'document_missing', kind })),
    );
  });

  it('marks an expired required document as document_expired', () => {
    const result = evaluateSellerDocumentReadiness(
      input({
        documents: [
          { kind: 'fishing_authority', validUntil: new Date('2026-11-01T00:00:00.000Z') },
        ],
      }),
    );
    expect(result.blockers).toContainEqual({
      code: 'document_expired',
      kind: 'fishing_authority',
    });
  });
});

describe('classifyDocumentExpiry', () => {
  it('is expired only after the valid_until instant', () => {
    const validUntil = new Date('2026-12-01T00:00:00.000Z');
    expect(classifyDocumentExpiry(validUntil, validUntil)).toBe('expiring');
    expect(classifyDocumentExpiry(validUntil, new Date('2026-12-01T00:00:00.001Z'))).toBe(
      'expired',
    );
  });

  it(`flags documents expiring within ${EXPIRY_ALERT_DAYS} days`, () => {
    const validUntil = new Date('2026-12-20T00:00:00.000Z');
    const atWindowStart = new Date(validUntil.getTime() - EXPIRY_ALERT_DAYS * 86_400_000);
    expect(classifyDocumentExpiry(validUntil, atWindowStart)).toBe('expiring');

    const justBeforeWindow = new Date(atWindowStart.getTime() - 1);
    expect(classifyDocumentExpiry(validUntil, justBeforeWindow)).toBe('valid');

    expect(classifyDocumentExpiry(validUntil, new Date('2026-12-10T00:00:00.000Z'))).toBe(
      'expiring',
    );
  });
});
