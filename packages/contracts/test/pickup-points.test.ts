import { describe, expect, it } from 'vitest';

import {
  pickupPointApproveBodySchema,
  pickupPointDeactivateBodySchema,
  pickupPointLinkBodySchema,
  pickupPointListQuerySchema,
  pickupPointPublicListResponseSchema,
  pickupPointStatusSchema,
  sellerPickupPointProposalBodySchema,
} from '../src/schemas/pickup-points.js';

const UUID = '11111111-1111-4111-8111-111111111111';

describe('pickupPointStatusSchema', () => {
  it.each(['proposed', 'approved', 'inactive'] as const)('accepts %s', (status) => {
    expect(pickupPointStatusSchema.safeParse(status).success).toBe(true);
  });

  it('rejects an unknown status', () => {
    expect(pickupPointStatusSchema.safeParse('rejected').success).toBe(false);
  });
});

describe('pickupPointPublicListResponseSchema', () => {
  it('accepts a list of public points', () => {
    const parsed = pickupPointPublicListResponseSchema.safeParse({
      points: [
        { id: UUID, name: 'Manly Boat Harbour', address: '1 Wyvernleigh Cl, Manly QLD 4179' },
      ],
    });
    expect(parsed.success).toBe(true);
  });

  it('rejects a point missing the address', () => {
    expect(
      pickupPointPublicListResponseSchema.safeParse({
        points: [{ id: UUID, name: 'Manly' }],
      }).success,
    ).toBe(false);
  });
});

describe('sellerPickupPointProposalBodySchema', () => {
  it('accepts a name and address within bounds', () => {
    expect(
      sellerPickupPointProposalBodySchema.safeParse({
        name: 'Manly Boat Harbour',
        address: '1 Wyvernleigh Cl, Manly QLD 4179',
      }).success,
    ).toBe(true);
  });

  it.each([
    { name: '', address: '1 Wyvernleigh Cl' },
    { name: 'x'.repeat(121), address: '1 Wyvernleigh Cl' },
    { name: 'Manly', address: '' },
    { name: 'Manly', address: 'x'.repeat(241) },
  ])('rejects out-of-bounds proposals: %j', (candidate) => {
    expect(sellerPickupPointProposalBodySchema.safeParse(candidate).success).toBe(false);
  });

  it('rejects unknown keys (A-05)', () => {
    expect(
      sellerPickupPointProposalBodySchema.safeParse({
        name: 'Manly Boat Harbour',
        address: '1 Wyvernleigh Cl',
        sellerAccountId: UUID,
      }).success,
    ).toBe(false);
  });
});

describe('pickupPointListQuerySchema', () => {
  it('defaults limit to 20 and coerces query strings', () => {
    const parsed = pickupPointListQuerySchema.parse({});
    expect(parsed.limit).toBe(20);
    expect(pickupPointListQuerySchema.parse({ limit: '5' }).limit).toBe(5);
  });

  it.each([{ limit: 0 }, { limit: 51 }, { cursor: 'x'.repeat(201) }, { status: 'rejected' }])(
    'rejects invalid query: %j',
    (candidate) => {
      expect(pickupPointListQuerySchema.safeParse(candidate).success).toBe(false);
    },
  );
});

describe('pickup point action bodies', () => {
  it('approve requires permission evidence within bounds', () => {
    expect(
      pickupPointApproveBodySchema.safeParse({ permissionEvidence: 'marina manager email on file' })
        .success,
    ).toBe(true);
    expect(pickupPointApproveBodySchema.safeParse({ permissionEvidence: '' }).success).toBe(false);
    expect(
      pickupPointApproveBodySchema.safeParse({ permissionEvidence: 'x'.repeat(1001) }).success,
    ).toBe(false);
  });

  it('deactivate accepts an optional reason', () => {
    expect(pickupPointDeactivateBodySchema.safeParse({}).success).toBe(true);
    expect(pickupPointDeactivateBodySchema.safeParse({ reason: 'lease ended' }).success).toBe(true);
    expect(pickupPointDeactivateBodySchema.safeParse({ reason: '' }).success).toBe(false);
  });

  it('link requires a seller uuid and an evidence note', () => {
    expect(
      pickupPointLinkBodySchema.safeParse({
        sellerAccountId: UUID,
        evidenceNote: 'shared berth agreement signed',
      }).success,
    ).toBe(true);
    expect(
      pickupPointLinkBodySchema.safeParse({ sellerAccountId: 'nope', evidenceNote: 'x' }).success,
    ).toBe(false);
    expect(
      pickupPointLinkBodySchema.safeParse({ sellerAccountId: UUID, evidenceNote: '' }).success,
    ).toBe(false);
  });

  it.each([
    [
      'approve',
      pickupPointApproveBodySchema,
      { permissionEvidence: 'on file', status: 'approved' },
    ],
    ['deactivate', pickupPointDeactivateBodySchema, { reason: 'lease ended', force: true }],
    [
      'link',
      pickupPointLinkBodySchema,
      { sellerAccountId: UUID, evidenceNote: 'x', status: 'approved' },
    ],
  ] as const)('rejects unknown keys on the %s body (A-05)', (_name, schema, candidate) => {
    expect(schema.safeParse(candidate).success).toBe(false);
  });
});
