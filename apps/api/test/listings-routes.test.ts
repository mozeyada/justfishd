import { describe, expect, it } from 'vitest';

import { listingSummarySchema, type ListingBody } from '@justfishd/contracts';

import { FakeAuditWriter } from '../src/adapters/fake-audit-writer.js';
import { FakeStorageProvider } from '../src/adapters/fake-storage-provider.js';
import { buildApp } from '../src/app.js';
import type { Env } from '../src/env.js';
import type {
  ListingDisplayContext,
  ListingPublishContext,
  ListingRow,
  PublicListingDetailRow,
} from '../src/repositories/listing-repository.js';
import { ListingService } from '../src/services/listing-service.js';
import type {
  ListingRepositoryPort,
  SellerDocumentRepositoryPort,
} from '../src/services/listing-service.js';

const env: Env = {
  DATABASE_URL: 'postgres://justfishd_app:justfishd_app@localhost:5432/justfishd',
  API_PORT: 4000,
  LOG_LEVEL: 'silent',
  NODE_ENV: 'test',
  IDENTITY_PROVIDER: 'fake',
  FOUNDER_ALLOWLIST: 'fake_user_zee',
};

const buyer = { authorization: 'Bearer fake_buyer_alice' };
const seller = { authorization: 'Bearer fake_seller_sam' };

const SELLER_ID = '11111111-1111-4111-8111-111111111111';
const LISTING_ID = '33333333-3333-4333-8333-333333333333';
const DRAFT_ID = '99999999-9999-4999-8999-999999999999';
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

const samMembership = {
  isApprovedMember: (userId: string) => Promise.resolve(userId === 'fake_user_sam'),
  getSellerAccountIdByUser: (userId: string) =>
    Promise.resolve(userId === 'fake_user_sam' ? SELLER_ID : undefined),
  getSellerAccountIdByUserAnyStatus: (userId: string) =>
    Promise.resolve(userId === 'fake_user_sam' ? SELLER_ID : undefined),
};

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

const display: ListingDisplayContext = {
  displaySellerName: 'Sam Seafoods',
  displayBoatName: null,
  displayVesselName: 'Samurai II',
  displayBoatMark: 'BM-123',
  displaySpeciesName: 'Snapper',
  displayPickupPointName: 'Manly Boat Harbour',
  displayPickupPointAddress: '1 Wyvernleigh Cl, Manly QLD 4179',
};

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

function memoryRepo(listings: ListingRow[] = []): MemoryListingRepo {
  return {
    listings,
    details: new Map(),
    publishContext: {
      sellerStatus: 'approved',
      vesselSymbols: ['L1'],
      speciesSymbol: 'L1',
      pickupPointStatus: 'approved',
      pickupPointLinked: true,
    },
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
          ? display
          : undefined,
      );
    },
    create({ sellerAccountId, vesselId, speciesId, pickupPointId, content, display: ctx }) {
      const row: ListingRow = {
        ...listingRow({
          id: `77777777-7777-4777-8777-${String(this.listings.length).padStart(12, '0')}`,
        }),
        sellerAccountId,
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
      this.listings.push(row);
      return Promise.resolve(row);
    },
    listBySeller(sellerAccountId, options) {
      const rows = this.listings
        .filter((row) => row.sellerAccountId === sellerAccountId)
        .filter((row) => options.status === undefined || row.status === options.status);
      return Promise.resolve({
        listings: rows.slice(0, options.limit),
        hasMore: rows.length > options.limit,
      });
    },
    listPublished(options) {
      const rows = this.listings.filter(
        (row) => row.status === 'published' && row.availableGrams > 0,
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

async function buildListingsApp(repo: MemoryListingRepo): Promise<{
  app: Awaited<ReturnType<typeof buildApp>>;
  audit: FakeAuditWriter;
  storage: FakeStorageProvider;
}> {
  const audit = new FakeAuditWriter();
  const storage = new FakeStorageProvider();
  const documents: SellerDocumentRepositoryPort = {
    listBySeller: () =>
      Promise.resolve([
        { kind: 'fishing_authority', validUntil: new Date('2027-06-01T00:00:00.000Z') },
        { kind: 'fisher_licence', validUntil: new Date('2027-06-01T00:00:00.000Z') },
        { kind: 'safe_food_accreditation', validUntil: new Date('2027-06-01T00:00:00.000Z') },
      ]),
  };
  const app = await buildApp(env, {
    sellerMembership: samMembership,
    sellerAccountResolver: samMembership,
    auditWriter: audit,
    listingService: new ListingService(repo, audit, samMembership, documents, storage),
  });
  return { app, audit, storage };
}

describe('public listing routes', () => {
  it('lists published listings without auth', async () => {
    const repo = memoryRepo([
      listingRow({ status: 'published' }),
      listingRow({
        id: '88888888-8888-4888-8888-888888888888',
        status: 'draft',
      }),
    ]);
    const { app } = await buildListingsApp(repo);

    const res = await app.inject({ method: 'GET', url: '/v1/listings' });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      listings: [
        {
          id: LISTING_ID,
          sellerDisplayName: 'Sam Seafoods',
          vesselName: 'Samurai II',
          boatMark: 'BM-123',
          speciesName: 'Snapper',
          pricePerKgCents: 4500,
        },
      ],
      nextCursor: null,
    });

    await app.close();
  });

  it('serves the published detail without auth and hides drafts as 404', async () => {
    const repo = memoryRepo([listingRow({ status: 'published' })]);
    repo.details.set(LISTING_ID, {
      bio: 'Family-run since 1987',
      handlingNote: 'Keep chilled',
      cookingTip: 'Best grilled',
    });
    const { app } = await buildListingsApp(repo);

    const detail = await app.inject({ method: 'GET', url: `/v1/listings/${LISTING_ID}` });
    expect(detail.statusCode).toBe(200);
    expect(detail.json()).toMatchObject({
      id: LISTING_ID,
      method: 'line',
      area: 'Moreton Bay',
      vesselName: 'Samurai II',
      boatMark: 'BM-123',
      bio: 'Family-run since 1987',
    });

    const draftRepo = memoryRepo([listingRow()]);
    const draftApp = await buildListingsApp(draftRepo);
    const hidden = await draftApp.app.inject({ method: 'GET', url: `/v1/listings/${LISTING_ID}` });
    expect(hidden.statusCode).toBe(404);
    expect(hidden.json()).toMatchObject({ code: 'NOT_FOUND' });

    await app.close();
    await draftApp.app.close();
  });

  it('rejects an invalid public cursor with a typed 400', async () => {
    const { app } = await buildListingsApp(memoryRepo([listingRow({ status: 'published' })]));

    const res = await app.inject({ method: 'GET', url: '/v1/listings?cursor=garbage' });

    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ code: 'VALIDATION_FAILED' });

    await app.close();
  });

  it('redirects the photo route to a short-lived signed URL without auth', async () => {
    const repo = memoryRepo([listingRow({ status: 'published' })]);
    const { app, storage } = await buildListingsApp(repo);
    await storage.putObject(PHOTO_KEY, new Uint8Array(3).fill(1), 'image/jpeg');

    const res = await app.inject({ method: 'GET', url: `/v1/listings/${LISTING_ID}/photo` });

    expect(res.statusCode).toBe(302);
    expect(res.headers.location).toBe(`https://storage.invalid/${PHOTO_KEY}?ttl=900`);
    expect(res.headers['cache-control']).toBe('private, max-age=300');

    await app.close();
  });

  it('returns 404 for the photo of a draft or unknown listing', async () => {
    const repo = memoryRepo([listingRow({ status: 'draft' })]);
    const { app } = await buildListingsApp(repo);

    const draft = await app.inject({ method: 'GET', url: `/v1/listings/${LISTING_ID}/photo` });
    expect(draft.statusCode).toBe(404);
    expect(draft.json()).toMatchObject({ code: 'NOT_FOUND' });

    const unknown = await app.inject({
      method: 'GET',
      url: '/v1/listings/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/photo',
    });
    expect(unknown.statusCode).toBe(404);
    expect(unknown.json()).toMatchObject({ code: 'NOT_FOUND' });

    await app.close();
  });
});

describe('seller listing routes', () => {
  it('creates a draft listing', async () => {
    const { app } = await buildListingsApp(memoryRepo());

    const res = await app.inject({
      method: 'POST',
      url: '/v1/seller/listings',
      headers: seller,
      payload: body(),
    });

    expect(res.statusCode).toBe(201);
    const summary = listingSummarySchema.parse(res.json());
    expect(summary).toMatchObject({ status: 'draft', speciesName: 'Snapper' });

    await app.close();
  });

  it('rejects a malformed body with a typed 400', async () => {
    const { app } = await buildListingsApp(memoryRepo());

    const res = await app.inject({
      method: 'POST',
      url: '/v1/seller/listings',
      headers: seller,
      payload: { ...body(), pricePerKgCents: 0 },
    });

    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ code: 'VALIDATION_FAILED' });

    await app.close();
  });

  it('lists the seller own listings with status filter', async () => {
    const repo = memoryRepo([
      listingRow(),
      listingRow({
        id: '88888888-8888-4888-8888-888888888888',
        status: 'published',
      }),
    ]);
    const { app } = await buildListingsApp(repo);

    const res = await app.inject({
      method: 'GET',
      url: '/v1/seller/listings?status=published',
      headers: seller,
    });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      listings: [{ id: '88888888-8888-4888-8888-888888888888', status: 'published' }],
      nextCursor: null,
    });

    await app.close();
  });

  it('edits a draft and refuses to edit a published listing', async () => {
    const { app } = await buildListingsApp(memoryRepo([listingRow()]));

    const edited = await app.inject({
      method: 'PUT',
      url: `/v1/seller/listings/${LISTING_ID}`,
      headers: seller,
      payload: body({ area: 'Stradbroke' }),
    });
    expect(edited.statusCode).toBe(200);
    expect(edited.json()).toMatchObject({ totalGrams: 20_000, status: 'draft' });

    const published = memoryRepo([listingRow({ status: 'published' })]);
    const publishedApp = await buildListingsApp(published);
    const refused = await publishedApp.app.inject({
      method: 'PUT',
      url: `/v1/seller/listings/${LISTING_ID}`,
      headers: seller,
      payload: body(),
    });
    expect(refused.statusCode).toBe(400);
    expect(refused.json()).toMatchObject({ code: 'INVALID_LISTING_STATUS_TRANSITION' });

    await app.close();
    await publishedApp.app.close();
  });

  it('publishes, closes and cancels through the seller routes with audits', async () => {
    const { app, audit } = await buildListingsApp(memoryRepo([listingRow()]));

    const publish = await app.inject({
      method: 'POST',
      url: `/v1/seller/listings/${LISTING_ID}/publish`,
      headers: seller,
    });
    expect(publish.statusCode).toBe(200);
    expect(publish.json()).toMatchObject({ status: 'published' });

    const close = await app.inject({
      method: 'POST',
      url: `/v1/seller/listings/${LISTING_ID}/close`,
      headers: seller,
    });
    expect(close.statusCode).toBe(200);
    expect(close.json()).toMatchObject({ status: 'closed' });

    const cancel = await app.inject({
      method: 'POST',
      url: `/v1/seller/listings/${LISTING_ID}/cancel`,
      headers: seller,
      payload: { reason: 'weather turned' },
    });
    expect(cancel.statusCode).toBe(400);
    expect(cancel.json()).toMatchObject({ code: 'INVALID_LISTING_STATUS_TRANSITION' });

    expect(audit.entries.map((entry) => entry.action)).toEqual([
      'listing_published',
      'listing_closed',
      'listing_cancelled',
    ]);
    expect(audit.entries[2]).toMatchObject({ after: null });

    await app.close();
  });

  it('refuses to publish an ineligible draft with PUBLISH_BLOCKED details (TB.5)', async () => {
    const repo = memoryRepo([listingRow()]);
    repo.publishContext = {
      sellerStatus: 'pending',
      vesselSymbols: ['L1'],
      speciesSymbol: 'L1',
      pickupPointStatus: 'approved',
      pickupPointLinked: true,
    };
    const { app, audit } = await buildListingsApp(repo);

    const res = await app.inject({
      method: 'POST',
      url: `/v1/seller/listings/${LISTING_ID}/publish`,
      headers: seller,
    });

    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({
      code: 'PUBLISH_BLOCKED',
      details: [{ code: 'seller_not_approved', kind: null }],
    });
    expect(repo.listings[0]?.status).toBe('draft');
    expect(audit.entries[0]).toMatchObject({ action: 'listing_publish_blocked', after: null });

    await app.close();
  });

  it('denies buyers and anonymous callers on seller routes', async () => {
    const { app } = await buildListingsApp(memoryRepo());

    const buyerAttempt = await app.inject({
      method: 'GET',
      url: '/v1/seller/listings',
      headers: buyer,
    });
    expect(buyerAttempt.statusCode).toBe(403);
    expect(buyerAttempt.json()).toMatchObject({ code: 'FORBIDDEN' });

    const anonymous = await app.inject({ method: 'GET', url: '/v1/seller/listings' });
    expect(anonymous.statusCode).toBe(401);

    await app.close();
  });

  it('lets a paused seller cancel their own listing but not publish (A-01)', async () => {
    const pausedMembership = {
      isApprovedMember: () => Promise.resolve(false),
      getSellerAccountIdByUser: () => Promise.resolve(undefined),
      getSellerAccountIdByUserAnyStatus: (userId: string) =>
        Promise.resolve(userId === 'fake_user_sam' ? SELLER_ID : undefined),
    };
    const repo = memoryRepo([
      listingRow({ id: DRAFT_ID, status: 'draft' }),
      listingRow({ status: 'published' }),
    ]);
    repo.publishContext = {
      sellerStatus: 'paused',
      vesselSymbols: ['L1'],
      speciesSymbol: 'L1',
      pickupPointStatus: 'approved',
      pickupPointLinked: true,
    };
    const audit = new FakeAuditWriter();
    const storage = new FakeStorageProvider();
    const documents: SellerDocumentRepositoryPort = {
      listBySeller: () =>
        Promise.resolve([
          { kind: 'fishing_authority', validUntil: new Date('2027-06-01T00:00:00.000Z') },
          { kind: 'fisher_licence', validUntil: new Date('2027-06-01T00:00:00.000Z') },
          { kind: 'safe_food_accreditation', validUntil: new Date('2027-06-01T00:00:00.000Z') },
        ]),
    };
    const app = await buildApp(env, {
      sellerMembership: pausedMembership,
      sellerAccountResolver: pausedMembership,
      auditWriter: audit,
      listingService: new ListingService(repo, audit, pausedMembership, documents, storage),
    });

    const publish = await app.inject({
      method: 'POST',
      url: `/v1/seller/listings/${DRAFT_ID}/publish`,
      headers: seller,
    });
    expect(publish.statusCode).toBe(400);
    expect(publish.json()).toMatchObject({
      code: 'PUBLISH_BLOCKED',
      details: [{ code: 'seller_not_approved', kind: null }],
    });
    expect(repo.listings.find((row) => row.id === DRAFT_ID)?.status).toBe('draft');

    const cancel = await app.inject({
      method: 'POST',
      url: `/v1/seller/listings/${LISTING_ID}/cancel`,
      headers: seller,
      payload: { reason: 'boat trouble' },
    });
    expect(cancel.statusCode).toBe(200);
    expect(cancel.json()).toMatchObject({ status: 'cancelled' });
    // A paused seller resolves as buyer: the audit records their real role.
    expect(audit.entries.map((entry) => entry.action)).toEqual([
      'listing_publish_blocked',
      'listing_cancelled',
    ]);
    expect(audit.entries[1]).toMatchObject({ role: 'buyer', after: { status: 'cancelled' } });

    await app.close();
  });
});
