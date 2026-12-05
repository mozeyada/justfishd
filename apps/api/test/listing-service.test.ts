import { describe, expect, it } from 'vitest';

import { AppError, type ListingBody } from '@justfishd/contracts';

import { FakeAuditWriter } from '../src/adapters/fake-audit-writer.js';
import { FakeStorageProvider } from '../src/adapters/fake-storage-provider.js';
import type { AuditWriterPort } from '../src/ports/audit-writer.js';
import type {
  ListingDisplayContext,
  ListingRow,
  PublicListingDetailRow,
} from '../src/repositories/listing-repository.js';
import {
  ListingService,
  type ListingActor,
  type ListingRepositoryPort,
  type SellerAccountResolverPort,
  type SellerDocumentRepositoryPort,
} from '../src/services/listing-service.js';
import type { ListingPublishContext } from '../src/repositories/listing-repository.js';

const seller: ListingActor = {
  userId: 'fake_user_sam',
  email: 'sam@example.com',
  role: 'seller',
};

const SELLER_ID = '11111111-1111-4111-8111-111111111111';
const OTHER_SELLER_ID = '22222222-2222-4222-8222-222222222222';
const LISTING_ID = '33333333-3333-4333-8333-333333333333';
const VESSEL_ID = '44444444-4444-4444-8444-444444444444';
const SPECIES_ID = '55555555-5555-4555-8555-555555555555';
const POINT_ID = '66666666-6666-4666-8666-666666666666';
const PHOTO_KEY = 'listings/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.jpg';

// L5: windows must be 60-240 minutes and start in the future; fixtures are
// generated relative to now so the schema refinements never reject them.
function pickupWindow(): { start: Date; end: Date } {
  const base = Date.now() + 24 * 60 * 60 * 1000;
  return { start: new Date(base), end: new Date(base + 2 * 60 * 60 * 1000) };
}

const samMembership: SellerAccountResolverPort = {
  getSellerAccountIdByUser: (userId) =>
    Promise.resolve(userId === 'fake_user_sam' ? SELLER_ID : undefined),
  getSellerAccountIdByUserAnyStatus: (userId) =>
    Promise.resolve(userId === 'fake_user_sam' ? SELLER_ID : undefined),
};

function validPublishContext(): ListingPublishContext {
  return {
    sellerStatus: 'approved',
    vesselSymbols: ['L1'],
    speciesSymbol: 'L1',
    pickupPointStatus: 'approved',
    pickupPointLinked: true,
  };
}

function currentDocuments(): SellerDocumentRepositoryPort {
  return {
    listBySeller: () =>
      Promise.resolve([
        { kind: 'fishing_authority', validUntil: new Date('2027-06-01T00:00:00.000Z') },
        { kind: 'fisher_licence', validUntil: new Date('2027-06-01T00:00:00.000Z') },
        { kind: 'safe_food_accreditation', validUntil: new Date('2027-06-01T00:00:00.000Z') },
      ]),
  };
}

function body(overrides: Partial<ListingBody> = {}): ListingBody {
  return {
    vesselId: VESSEL_ID,
    speciesId: SPECIES_ID,
    pickupPointId: POINT_ID,
    totalGrams: 20_000,
    minGrams: 500,
    pricePerKgCents: 4500,
    caughtAt: '2026-11-28T02:00:00.000Z',
    method: 'line',
    port: null,
    area: 'Moreton Bay',
    sizeNote: null,
    photoKey: PHOTO_KEY,
    pickupWindowStart: pickupWindow().start.toISOString(),
    pickupWindowEnd: pickupWindow().end.toISOString(),
    ...overrides,
  };
}

function display(): ListingDisplayContext {
  return {
    displaySellerName: 'Sam Seafoods',
    displayBoatName: null,
    displayVesselName: 'Samurai II',
    displayBoatMark: 'BM-123',
    displaySpeciesName: 'Snapper',
    displayPickupPointName: 'Manly Boat Harbour',
    displayPickupPointAddress: '1 Wyvernleigh Cl, Manly QLD 4179',
  };
}

function listingRow(overrides: Partial<ListingRow> = {}): ListingRow {
  return {
    id: LISTING_ID,
    sellerAccountId: SELLER_ID,
    vesselId: VESSEL_ID,
    speciesId: SPECIES_ID,
    pickupPointId: POINT_ID,
    status: 'draft',
    totalGrams: 20_000,
    availableGrams: 20_000,
    minGrams: 500,
    pricePerKgCents: 4500n,
    caughtAt: new Date('2026-11-28T02:00:00.000Z'),
    method: 'line',
    port: null,
    area: 'Moreton Bay',
    sizeNote: null,
    photoKey: PHOTO_KEY,
    pickupWindowStart: pickupWindow().start,
    pickupWindowEnd: pickupWindow().end,
    displaySellerName: 'Sam Seafoods',
    displayBoatName: null,
    displayVesselName: 'Samurai II',
    displayBoatMark: 'BM-123',
    displaySpeciesName: 'Snapper',
    displayPickupPointName: 'Manly Boat Harbour',
    displayPickupPointAddress: '1 Wyvernleigh Cl, Manly QLD 4179',
    isShare: false,
    deliveryZoneId: null,
    createdAt: new Date('2026-11-28T01:00:00.000Z'),
    updatedAt: new Date('2026-11-28T01:00:00.000Z'),
    ...overrides,
  };
}

interface MemoryListingRepo extends ListingRepositoryPort {
  listings: ListingRow[];
  details: Map<string, Omit<PublicListingDetailRow, 'listing'>>;
  publishContext: ListingPublishContext | undefined;
}

function isBefore(row: ListingRow, after: { createdAt: Date; id: string }): boolean {
  return (
    row.createdAt.getTime() < after.createdAt.getTime() ||
    (row.createdAt.getTime() === after.createdAt.getTime() && row.id < after.id)
  );
}

function memoryRepo(listings: ListingRow[] = []): MemoryListingRepo {
  return {
    listings,
    details: new Map(),
    publishContext: validPublishContext(),
    vesselBelongsToSeller(vesselId, sellerAccountId) {
      return Promise.resolve(vesselId === VESSEL_ID && sellerAccountId === SELLER_ID);
    },
    pickupPointBelongsToSeller(pickupPointId, sellerAccountId) {
      return Promise.resolve(pickupPointId === POINT_ID && sellerAccountId === SELLER_ID);
    },
    speciesActive(speciesId) {
      return Promise.resolve(speciesId === SPECIES_ID);
    },
    getDisplayContext({ sellerAccountId, vesselId, speciesId, pickupPointId }) {
      return Promise.resolve(
        sellerAccountId === SELLER_ID &&
          vesselId === VESSEL_ID &&
          speciesId === SPECIES_ID &&
          pickupPointId === POINT_ID
          ? display()
          : undefined,
      );
    },
    create({ sellerAccountId, vesselId, speciesId, pickupPointId, content, display: ctx }) {
      const row: ListingRow = {
        id: `77777777-7777-4777-8777-${String(this.listings.length).padStart(12, '0')}`,
        sellerAccountId,
        vesselId,
        speciesId,
        pickupPointId,
        status: 'draft',
        totalGrams: content.totalGrams,
        availableGrams: content.totalGrams,
        minGrams: content.minGrams,
        pricePerKgCents: content.pricePerKgCents,
        caughtAt: content.caughtAt,
        method: content.method,
        port: content.port,
        area: content.area,
        sizeNote: content.sizeNote,
        photoKey: content.photoKey,
        pickupWindowStart: content.pickupWindowStart,
        pickupWindowEnd: content.pickupWindowEnd,
        displaySellerName: ctx.displaySellerName,
        displayBoatName: ctx.displayBoatName,
        displayVesselName: ctx.displayVesselName,
        displayBoatMark: ctx.displayBoatMark,
        displaySpeciesName: ctx.displaySpeciesName,
        displayPickupPointName: ctx.displayPickupPointName,
        displayPickupPointAddress: ctx.displayPickupPointAddress,
        isShare: false,
        deliveryZoneId: null,
        createdAt: new Date('2026-11-28T01:00:00.000Z'),
        updatedAt: new Date('2026-11-28T01:00:00.000Z'),
      };
      this.listings.push(row);
      return Promise.resolve(row);
    },
    listBySeller(sellerAccountId, options) {
      const rows = this.listings
        .filter((row) => row.sellerAccountId === sellerAccountId)
        .filter((row) => options.status === undefined || row.status === options.status)
        .filter((row) => options.after === undefined || isBefore(row, options.after))
        .sort(
          (a, b) =>
            b.createdAt.getTime() - a.createdAt.getTime() ||
            (a.id < b.id ? 1 : a.id > b.id ? -1 : 0),
        );
      return Promise.resolve({
        listings: rows.slice(0, options.limit),
        hasMore: rows.length > options.limit,
      });
    },
    listPublished(options) {
      const rows = this.listings
        .filter((row) => row.status === 'published' && row.availableGrams > 0)
        .filter((row) => options.after === undefined || isBefore(row, options.after))
        .sort(
          (a, b) =>
            b.createdAt.getTime() - a.createdAt.getTime() ||
            (a.id < b.id ? 1 : a.id > b.id ? -1 : 0),
        );
      return Promise.resolve({
        listings: rows.slice(0, options.limit),
        hasMore: rows.length > options.limit,
      });
    },
    getOwnedById(id, sellerAccountId) {
      return Promise.resolve(
        this.listings.find((row) => row.id === id && row.sellerAccountId === sellerAccountId),
      );
    },
    getPublishContext(id, sellerAccountId) {
      const owned = this.listings.some(
        (row) => row.id === id && row.sellerAccountId === sellerAccountId,
      );
      return Promise.resolve(owned ? this.publishContext : undefined);
    },
    getPublishedDetail(id) {
      const row = this.listings.find(
        (candidate) => candidate.id === id && candidate.status === 'published',
      );
      if (row === undefined) {
        return Promise.resolve(undefined);
      }
      const detail = this.details.get(id);
      return Promise.resolve({
        listing: row,
        bio: detail?.bio ?? null,
        handlingNote: detail?.handlingNote ?? null,
        cookingTip: detail?.cookingTip ?? null,
      });
    },
    getPublishedPhotoKey(id) {
      const row = this.listings.find(
        (candidate) => candidate.id === id && candidate.status === 'published',
      );
      return Promise.resolve(row?.photoKey);
    },
    updateContent(
      id,
      sellerAccountId,
      { vesselId, speciesId, pickupPointId, content, display: ctx },
    ) {
      const index = this.listings.findIndex(
        (row) => row.id === id && row.sellerAccountId === sellerAccountId && row.status === 'draft',
      );
      if (index === -1) {
        return Promise.resolve(undefined);
      }
      const current = this.listings[index];
      if (current === undefined) {
        return Promise.resolve(undefined);
      }
      const updated: ListingRow = {
        ...current,
        vesselId,
        speciesId,
        pickupPointId,
        totalGrams: content.totalGrams,
        availableGrams: content.totalGrams,
        minGrams: content.minGrams,
        pricePerKgCents: content.pricePerKgCents,
        caughtAt: content.caughtAt,
        method: content.method,
        port: content.port,
        area: content.area,
        sizeNote: content.sizeNote,
        photoKey: content.photoKey,
        pickupWindowStart: content.pickupWindowStart,
        pickupWindowEnd: content.pickupWindowEnd,
        displaySellerName: ctx.displaySellerName,
        displayBoatName: ctx.displayBoatName,
        displayVesselName: ctx.displayVesselName,
        displayBoatMark: ctx.displayBoatMark,
        displaySpeciesName: ctx.displaySpeciesName,
        displayPickupPointName: ctx.displayPickupPointName,
        displayPickupPointAddress: ctx.displayPickupPointAddress,
      };
      this.listings = this.listings.map((row) => (row.id === id ? updated : row));
      return Promise.resolve(updated);
    },
    transitionStatus(id, sellerAccountId, from, to) {
      const index = this.listings.findIndex(
        (row) => row.id === id && row.sellerAccountId === sellerAccountId && row.status === from,
      );
      if (index === -1) {
        return Promise.resolve(undefined);
      }
      const current = this.listings[index];
      if (current === undefined) {
        return Promise.resolve(undefined);
      }
      const updated: ListingRow = { ...current, status: to };
      this.listings = this.listings.map((row) => (row.id === id ? updated : row));
      return Promise.resolve(updated);
    },
  };
}

function service(
  repo: MemoryListingRepo,
  audit: AuditWriterPort = new FakeAuditWriter(),
  documents: SellerDocumentRepositoryPort = currentDocuments(),
): ListingService {
  return new ListingService(repo, audit, samMembership, documents, new FakeStorageProvider());
}

function expectAppError(promise: Promise<unknown>, code: string): Promise<void> {
  return expect(promise).rejects.toSatisfy(
    (error: unknown) => error instanceof AppError && error.code === code,
  );
}

describe('ListingService create', () => {
  it('creates a draft with snapshotted display fields', async () => {
    const repo = memoryRepo();

    const result = await service(repo).create('fake_user_sam', body());

    expect(result).toMatchObject({
      status: 'draft',
      speciesId: SPECIES_ID,
      speciesName: 'Snapper',
      totalGrams: 20_000,
      availableGrams: 20_000,
      pricePerKgCents: 4500,
    });
    expect(repo.listings).toHaveLength(1);
    expect(repo.listings[0]).toMatchObject({
      sellerAccountId: SELLER_ID,
      photoKey: PHOTO_KEY,
      displaySellerName: 'Sam Seafoods',
      displayVesselName: 'Samurai II',
      displayBoatMark: 'BM-123',
      displaySpeciesName: 'Snapper',
      displayPickupPointName: 'Manly Boat Harbour',
    });
  });

  it('refuses a listing for a user without a seller account', async () => {
    await expectAppError(service(memoryRepo()).create('fake_buyer_alice', body()), 'NOT_FOUND');
  });

  it('rejects an unknown vessel, pickup point and species with NOT_FOUND', async () => {
    await expectAppError(
      service(memoryRepo()).create('fake_user_sam', body({ vesselId: OTHER_SELLER_ID })),
      'NOT_FOUND',
    );
    await expectAppError(
      service(memoryRepo()).create('fake_user_sam', body({ pickupPointId: OTHER_SELLER_ID })),
      'NOT_FOUND',
    );
    await expectAppError(
      service(memoryRepo()).create('fake_user_sam', body({ speciesId: OTHER_SELLER_ID })),
      'NOT_FOUND',
    );
  });
});

describe('ListingService listOwn', () => {
  it('paginates with the keyset cursor and rejects invalid cursors', async () => {
    const older = listingRow({
      createdAt: new Date('2026-11-27T01:00:00.000Z'),
    });
    const newer = listingRow({
      id: '88888888-8888-4888-8888-888888888888',
      createdAt: new Date('2026-11-28T01:00:00.000Z'),
    });
    const otherSellers = listingRow({
      id: '99999999-9999-4999-8999-999999999999',
      sellerAccountId: OTHER_SELLER_ID,
    });
    const repo = memoryRepo([older, newer, otherSellers]);

    const page = await service(repo).listOwn('fake_user_sam', { limit: 1 });

    expect(page.listings.map((listing) => listing.id)).toEqual([newer.id]);
    expect(page.nextCursor).toBe('2026-11-28T01:00:00.000Z|88888888-8888-4888-8888-888888888888');

    const second = await service(repo).listOwn('fake_user_sam', {
      limit: 1,
      cursor: page.nextCursor ?? undefined,
    });
    expect(second.listings.map((listing) => listing.id)).toEqual([older.id]);
    expect(second.nextCursor).toBeNull();

    await expectAppError(
      service(repo).listOwn('fake_user_sam', { limit: 10, cursor: 'garbage' }),
      'VALIDATION_FAILED',
    );
  });
});

describe('ListingService update', () => {
  it('edits a draft and resets available grams to the new total', async () => {
    const repo = memoryRepo([listingRow()]);

    const result = await service(repo).update(
      'fake_user_sam',
      LISTING_ID,
      body({ totalGrams: 10_000, minGrams: 500, area: 'Stradbroke' }),
    );

    expect(result).toMatchObject({ totalGrams: 10_000, availableGrams: 10_000 });
    expect(repo.listings[0]?.area).toBe('Stradbroke');
  });

  it('refuses to edit a published listing', async () => {
    const repo = memoryRepo([listingRow({ status: 'published' })]);

    await expectAppError(
      service(repo).update('fake_user_sam', LISTING_ID, body()),
      'INVALID_LISTING_STATUS_TRANSITION',
    );
  });

  it('hides a missing or foreign listing as NOT_FOUND', async () => {
    await expectAppError(
      service(memoryRepo()).update('fake_user_sam', LISTING_ID, body()),
      'NOT_FOUND',
    );
    const foreign = listingRow({ sellerAccountId: OTHER_SELLER_ID });
    await expectAppError(
      service(memoryRepo([foreign])).update('fake_user_sam', LISTING_ID, body()),
      'NOT_FOUND',
    );
  });
});

describe('ListingService transitions', () => {
  it('publishes a draft and audits the transition', async () => {
    const repo = memoryRepo([listingRow()]);
    const audit = new FakeAuditWriter();

    const result = await service(repo, audit).publish(
      seller,
      LISTING_ID,
      'req-1',
      '127.0.0.1',
      '/v1/seller/listings/:listingId/publish',
    );

    expect(result.status).toBe('published');
    expect(audit.entries).toHaveLength(1);
    expect(audit.entries[0]).toMatchObject({
      action: 'listing_published',
      entityType: 'listing',
      entityId: LISTING_ID,
      before: { status: 'draft' },
      after: { status: 'published' },
    });
  });

  it('refuses to publish a non-draft and audits the denial', async () => {
    const repo = memoryRepo([listingRow({ status: 'closed' })]);
    const audit = new FakeAuditWriter();

    await expectAppError(
      service(repo, audit).publish(seller, LISTING_ID, 'req-2', '127.0.0.1', '/t'),
      'INVALID_LISTING_STATUS_TRANSITION',
    );
    expect(repo.listings[0]?.status).toBe('closed');
    expect(audit.entries[0]).toMatchObject({
      action: 'listing_published',
      before: { status: 'closed' },
      after: null,
    });
  });

  it('reports a lost concurrent transition', async () => {
    const repo = memoryRepo([listingRow()]);
    repo.transitionStatus = () => Promise.resolve(undefined);
    const audit = new FakeAuditWriter();

    await expect(
      service(repo, audit).publish(seller, LISTING_ID, 'req-3', '127.0.0.1', '/t'),
    ).rejects.toSatisfy(
      (error: unknown) =>
        error instanceof AppError &&
        error.code === 'INVALID_LISTING_STATUS_TRANSITION' &&
        error.message.includes('concurrently'),
    );
    expect(audit.entries).toHaveLength(2);
    // The attempt entry claims the target status; the corrective entry
    // records the state that actually persisted (A-06).
    expect(audit.entries[0]).toMatchObject({
      action: 'listing_published',
      after: { status: 'published' },
    });
    expect(audit.entries[1]).toMatchObject({
      action: 'listing_published',
      before: { status: 'draft' },
      after: null,
    });
  });

  it('closes a published listing', async () => {
    const repo = memoryRepo([listingRow({ status: 'published' })]);
    const audit = new FakeAuditWriter();

    const result = await service(repo, audit).close(seller, LISTING_ID, 'req-4', '127.0.0.1', '/t');

    expect(result.status).toBe('closed');
    expect(audit.entries[0]).toMatchObject({
      action: 'listing_closed',
      after: { status: 'closed' },
    });
  });

  it('cancels a draft and a published listing with a recorded reason', async () => {
    const repo = memoryRepo([listingRow()]);
    const audit = new FakeAuditWriter();

    const result = await service(repo, audit).cancel(
      seller,
      LISTING_ID,
      'weather turned',
      'req-5',
      '127.0.0.1',
      '/t',
    );

    expect(result.status).toBe('cancelled');
    expect(audit.entries[0]).toMatchObject({
      action: 'listing_cancelled',
      before: { status: 'draft' },
      after: { status: 'cancelled', reason: 'weather turned' },
    });
  });

  it('refuses to cancel a closed listing', async () => {
    const repo = memoryRepo([listingRow({ status: 'closed' })]);
    const audit = new FakeAuditWriter();

    await expectAppError(
      service(repo, audit).cancel(seller, LISTING_ID, 'why', 'req-6', '127.0.0.1', '/t'),
      'INVALID_LISTING_STATUS_TRANSITION',
    );
    expect(audit.entries[0]).toMatchObject({ action: 'listing_cancelled', after: null });
  });

  it('fails closed: an audit-write failure aborts the publish before any change', async () => {
    const repo = memoryRepo([listingRow()]);
    const failingAudit: AuditWriterPort = {
      write: () => Promise.reject(new Error('audit store down')),
    };

    await expect(
      service(repo, failingAudit).publish(seller, LISTING_ID, 'req-7', '127.0.0.1', '/t'),
    ).rejects.toThrow('audit store down');

    expect(repo.listings[0]?.status).toBe('draft');
  });
});

describe('ListingService publish eligibility (TB.5)', () => {
  const publishTarget = '/v1/seller/listings/:listingId/publish';

  async function expectBlocked(
    repo: MemoryListingRepo,
    audit: FakeAuditWriter,
    expectedDetails: Array<{ code: string; kind: string | null }>,
  ): Promise<void> {
    const promise = service(repo, audit).publish(
      seller,
      LISTING_ID,
      'req-b',
      '127.0.0.1',
      publishTarget,
    );
    await expect(promise).rejects.toSatisfy((error: unknown) => {
      return (
        error instanceof AppError &&
        error.code === 'PUBLISH_BLOCKED' &&
        JSON.stringify(error.details) === JSON.stringify(expectedDetails)
      );
    });
    expect(repo.listings[0]?.status).toBe('draft');
    expect(audit.entries).toHaveLength(1);
    expect(audit.entries[0]).toMatchObject({
      action: 'listing_publish_blocked',
      entityType: 'listing',
      entityId: LISTING_ID,
      before: { status: 'draft' },
      after: null,
    });
  }

  it('publishes a draft when every gate passes', async () => {
    const repo = memoryRepo([listingRow()]);
    const audit = new FakeAuditWriter();

    const result = await service(repo, audit).publish(
      seller,
      LISTING_ID,
      'req-a',
      '127.0.0.1',
      publishTarget,
    );

    expect(result.status).toBe('published');
    expect(audit.entries).toHaveLength(1);
    expect(audit.entries[0]).toMatchObject({ action: 'listing_published' });
  });

  it('blocks an unapproved seller and audits the refusal', async () => {
    const repo = memoryRepo([listingRow()]);
    repo.publishContext = { ...validPublishContext(), sellerStatus: 'pending' };
    await expectBlocked(repo, new FakeAuditWriter(), [{ code: 'seller_not_approved', kind: null }]);
  });

  it('blocks a missing required document with its kind', async () => {
    const repo = memoryRepo([listingRow()]);
    const audit = new FakeAuditWriter();
    const documents: SellerDocumentRepositoryPort = {
      listBySeller: () =>
        Promise.resolve([
          { kind: 'fishing_authority', validUntil: new Date('2027-06-01T00:00:00.000Z') },
        ]),
    };
    const s = service(repo, audit, documents);

    await expect(
      s.publish(seller, LISTING_ID, 'req-b', '127.0.0.1', publishTarget),
    ).rejects.toSatisfy((error: unknown) => {
      return (
        error instanceof AppError &&
        error.code === 'PUBLISH_BLOCKED' &&
        JSON.stringify(error.details) ===
          JSON.stringify([
            { code: 'document_missing', kind: 'fisher_licence' },
            { code: 'document_missing', kind: 'safe_food_accreditation' },
          ])
      );
    });
    expect(repo.listings[0]?.status).toBe('draft');
    expect(audit.entries[0]).toMatchObject({ action: 'listing_publish_blocked', after: null });
  });

  it('blocks an expired document as document_expired', async () => {
    const repo = memoryRepo([listingRow()]);
    const audit = new FakeAuditWriter();
    const documents: SellerDocumentRepositoryPort = {
      listBySeller: () =>
        Promise.resolve([
          { kind: 'fishing_authority', validUntil: new Date('2026-11-01T00:00:00.000Z') },
          { kind: 'fisher_licence', validUntil: new Date('2027-06-01T00:00:00.000Z') },
          { kind: 'safe_food_accreditation', validUntil: new Date('2027-06-01T00:00:00.000Z') },
        ]),
    };

    await expect(
      service(repo, audit, documents).publish(
        seller,
        LISTING_ID,
        'req-b',
        '127.0.0.1',
        publishTarget,
      ),
    ).rejects.toSatisfy((error: unknown) => {
      return (
        error instanceof AppError &&
        error.code === 'PUBLISH_BLOCKED' &&
        JSON.stringify(error.details) ===
          JSON.stringify([{ code: 'document_expired', kind: 'fishing_authority' }])
      );
    });
  });

  it('blocks a species whose symbol is not on the vessel', async () => {
    const repo = memoryRepo([listingRow()]);
    repo.publishContext = { ...validPublishContext(), speciesSymbol: 'N11' };
    await expectBlocked(repo, new FakeAuditWriter(), [
      { code: 'species_not_permitted', kind: null },
    ]);
  });

  it('blocks an unlinked or unapproved pickup point', async () => {
    const unlinked = memoryRepo([listingRow()]);
    unlinked.publishContext = { ...validPublishContext(), pickupPointLinked: false };
    await expectBlocked(unlinked, new FakeAuditWriter(), [
      { code: 'pickup_point_not_linked', kind: null },
    ]);

    const unapproved = memoryRepo([listingRow()]);
    unapproved.publishContext = { ...validPublishContext(), pickupPointStatus: 'proposed' };
    await expectBlocked(unapproved, new FakeAuditWriter(), [
      { code: 'pickup_point_not_approved', kind: null },
    ]);
  });

  it('does not run the gate for non-draft listings', async () => {
    const repo = memoryRepo([listingRow({ status: 'published' })]);
    const audit = new FakeAuditWriter();
    const documents: SellerDocumentRepositoryPort = {
      listBySeller: () => Promise.resolve([]),
    };

    await expectAppError(
      service(repo, audit, documents).publish(seller, LISTING_ID, 'req-b', '127.0.0.1', '/t'),
      'INVALID_LISTING_STATUS_TRANSITION',
    );
    expect(audit.entries[0]).toMatchObject({ action: 'listing_published' });
  });

  it('fails closed when the eligibility audit cannot be written', async () => {
    const repo = memoryRepo([listingRow()]);
    repo.publishContext = { ...validPublishContext(), sellerStatus: 'rejected' };
    const failingAudit: AuditWriterPort = {
      write: () => Promise.reject(new Error('audit store down')),
    };

    await expect(
      service(repo, failingAudit).publish(seller, LISTING_ID, 'req-b', '127.0.0.1', publishTarget),
    ).rejects.toThrow('audit store down');
    expect(repo.listings[0]?.status).toBe('draft');
  });
});

describe('ListingService public feed', () => {
  it('exposes only published listings with stock, newest first', async () => {
    const published = listingRow({ status: 'published' });
    const soldOut = listingRow({
      id: '88888888-8888-4888-8888-888888888888',
      status: 'published',
      availableGrams: 0,
      createdAt: new Date('2026-11-27T01:00:00.000Z'),
    });
    const draft = listingRow({
      id: '99999999-9999-4999-8999-999999999999',
      status: 'draft',
      createdAt: new Date('2026-11-26T01:00:00.000Z'),
    });
    const repo = memoryRepo([draft, soldOut, published]);

    const result = await service(repo).listPublic({ cursor: undefined, limit: 10 });

    expect(result.listings.map((listing) => listing.id)).toEqual([published.id]);
    expect(result.nextCursor).toBeNull();
    expect(result.listings[0]).toMatchObject({
      sellerDisplayName: 'Sam Seafoods',
      vesselName: 'Samurai II',
      boatMark: 'BM-123',
      speciesName: 'Snapper',
      pricePerKgCents: 4500,
      availableGrams: 20_000,
      pickupPointName: 'Manly Boat Harbour',
    });
  });

  it('returns the published detail with bio and species notes, 404 otherwise', async () => {
    const repo = memoryRepo([listingRow({ status: 'published' })]);
    repo.details.set(LISTING_ID, {
      bio: 'Family-run since 1987',
      handlingNote: 'Keep chilled',
      cookingTip: 'Best grilled',
    });

    const detail = await service(repo).getPublic(LISTING_ID);

    expect(detail).toMatchObject({
      id: LISTING_ID,
      method: 'line',
      area: 'Moreton Bay',
      vesselName: 'Samurai II',
      boatMark: 'BM-123',
      bio: 'Family-run since 1987',
      handlingNote: 'Keep chilled',
      cookingTip: 'Best grilled',
    });

    await expectAppError(service(memoryRepo([listingRow()])).getPublic(LISTING_ID), 'NOT_FOUND');
  });

  it('rejects an invalid public cursor', async () => {
    await expectAppError(
      service(memoryRepo([listingRow({ status: 'published' })])).listPublic({
        cursor: 'garbage',
        limit: 10,
      }),
      'VALIDATION_FAILED',
    );
  });

  it('signs the photo of a published listing with a 15-minute TTL', async () => {
    const svc = service(memoryRepo([listingRow({ status: 'published' })]));

    const url = await svc.getPublicPhotoUrl(LISTING_ID);

    expect(url).toBe(`https://storage.invalid/${PHOTO_KEY}?ttl=900`);
  });

  it('returns NOT_FOUND for draft and unknown listings', async () => {
    const draft = listingRow({ status: 'draft' });
    const svc = service(memoryRepo([draft]));

    await expectAppError(svc.getPublicPhotoUrl(draft.id), 'NOT_FOUND');
    await expectAppError(
      svc.getPublicPhotoUrl('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
      'NOT_FOUND',
    );
  });
});
