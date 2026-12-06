import { config as loadDotenv } from 'dotenv';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';

import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { eq } from 'drizzle-orm';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import * as schema from '../src/db/schema.js';
import { ListingRepository } from '../src/repositories/listing-repository.js';
import type {
  ListingContentInput,
  ListingDisplayContext,
} from '../src/repositories/listing-repository.js';
import { SellerProfileRepository } from '../src/repositories/seller-profile-repository.js';

loadDotenv({ path: resolve(import.meta.dirname, '../../../.env') });

const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;

const describeWithDb = TEST_DATABASE_URL ? describe : describe.skip;

function inserted<T>(rows: Array<T | undefined>): T {
  const row = rows[0];
  if (row === undefined) {
    throw new Error('expected one inserted row');
  }
  return row;
}

describeWithDb('ListingRepository (real Postgres)', () => {
  let pool: Pool;
  let repo: ListingRepository;
  let profileRepo: SellerProfileRepository;
  let db: ReturnType<typeof drizzle<typeof schema>>;

  beforeAll(async () => {
    pool = new Pool({ connectionString: TEST_DATABASE_URL, max: 5 });
    db = drizzle(pool, { schema });
    await migrate(db, { migrationsFolder: resolve(import.meta.dirname, '../drizzle') });
    repo = new ListingRepository(db);
    profileRepo = new SellerProfileRepository(db);
  });

  beforeEach(async () => {
    await pool.query(
      'TRUNCATE TABLE listings, species, vessels, seller_pickup_points, pickup_points, seller_accounts CASCADE',
    );
  });

  afterAll(async () => {
    await pool.end();
  });

  async function seedSeller(overrides: Partial<typeof schema.sellerAccounts.$inferInsert> = {}) {
    return inserted(
      await db
        .insert(schema.sellerAccounts)
        .values({
          abn: `it-abn-${randomUUID()}`,
          legalName: `IT Fisher ${randomUUID()}`,
          displayName: 'IT Fisher',
          primaryMethod: 'line',
          status: 'approved',
          bio: 'Family-run since 1987',
          ...overrides,
        })
        .returning(),
    );
  }

  async function seedSpecies(overrides: Partial<typeof schema.species.$inferInsert> = {}) {
    return inserted(
      await db
        .insert(schema.species)
        .values({
          name: `Snapper ${randomUUID()}`,
          active: true,
          handlingNote: 'Keep chilled',
          cookingTip: 'Best grilled',
          ...overrides,
        })
        .returning(),
    );
  }

  async function seedVessel(
    sellerAccountId: string,
    overrides: Partial<typeof schema.vessels.$inferInsert> = {},
  ) {
    return inserted(
      await db
        .insert(schema.vessels)
        .values({
          sellerAccountId,
          name: 'Samurai II',
          boatMark: `BM-${randomUUID()}`,
          licence: 'LIC-123',
          permittedSymbols: ['L1'],
          ...overrides,
        })
        .returning(),
    );
  }

  async function seedPoint(
    sellerAccountId: string,
    overrides: Partial<typeof schema.pickupPoints.$inferInsert> = {},
  ) {
    return inserted(
      await db
        .insert(schema.pickupPoints)
        .values({
          name: `Manly ${randomUUID()}`,
          address: '1 Wyvernleigh Cl, Manly QLD 4179',
          status: 'approved',
          proposedBySellerAccountId: sellerAccountId,
          ...overrides,
        })
        .returning(),
    );
  }

  function content(overrides: Partial<ListingContentInput> = {}): ListingContentInput {
    // L5: windows must be 60-240 minutes and start in the future; generated
    // relative to now so a future schema/route validation never rejects them.
    const base = Date.now() + 24 * 60 * 60 * 1000;
    return {
      totalGrams: 20_000,
      minGrams: 500,
      pricePerKgCents: 4500n,
      caughtAt: new Date('2026-11-28T02:00:00.000Z'),
      method: 'line',
      port: null,
      area: 'Moreton Bay',
      sizeNote: null,
      photoKey: `listings/${randomUUID()}.jpg`,
      pickupWindowStart: new Date(base),
      pickupWindowEnd: new Date(base + 2 * 60 * 60 * 1000),
      ...overrides,
    };
  }

  function displayCtx(): ListingDisplayContext {
    return {
      displaySellerName: 'IT Fisher',
      displayBoatName: 'Samurai II',
      displayVesselName: 'Samurai II',
      displayBoatMark: 'BM-123',
      displaySpeciesName: 'Snapper',
      displayPickupPointName: 'Manly',
      displayPickupPointAddress: '1 Wyvernleigh Cl, Manly QLD 4179',
    };
  }

  it('resolves vessel and pickup point ownership and species activity', async () => {
    const seller = await seedSeller();
    const other = await seedSeller();
    const species = await seedSpecies();
    const vessel = await seedVessel(seller.id);
    const point = await seedPoint(seller.id);
    const otherPoint = await seedPoint(other.id);

    await expect(repo.vesselBelongsToSeller(vessel.id, seller.id)).resolves.toBe(true);
    await expect(repo.vesselBelongsToSeller(vessel.id, other.id)).resolves.toBe(false);

    await expect(repo.pickupPointBelongsToSeller(point.id, seller.id)).resolves.toBe(true);
    await expect(repo.pickupPointBelongsToSeller(otherPoint.id, seller.id)).resolves.toBe(false);

    await expect(repo.speciesActive(species.id)).resolves.toBe(true);
    const inactive = await seedSpecies({ active: false });
    await expect(repo.speciesActive(inactive.id)).resolves.toBe(false);
  });

  it('snapshots vessel name and boat mark from the verified vessel record (Finding 4)', async () => {
    // The seller profile boat name is free text; the listing must show the
    // vessel name and boat mark from the verified vessels record instead.
    const seller = await seedSeller({ boatName: 'Profile Boat' });
    const species = await seedSpecies({ name: 'Snapper' });
    const vessel = await seedVessel(seller.id, { name: 'Samurai II', boatMark: 'BM-777' });
    const point = await seedPoint(seller.id);

    const context = await repo.getDisplayContext({
      sellerAccountId: seller.id,
      vesselId: vessel.id,
      speciesId: species.id,
      pickupPointId: point.id,
    });

    expect(context).toMatchObject({
      displaySellerName: 'IT Fisher',
      displayBoatName: 'Profile Boat',
      displayVesselName: 'Samurai II',
      displayBoatMark: 'BM-777',
      displaySpeciesName: 'Snapper',
    });
    if (context === undefined) {
      throw new Error('expected display context');
    }

    const row = await repo.create({
      sellerAccountId: seller.id,
      vesselId: vessel.id,
      speciesId: species.id,
      pickupPointId: point.id,
      content: content(),
      display: context,
    });
    expect(row.displayVesselName).toBe('Samurai II');
    expect(row.displayBoatMark).toBe('BM-777');
  });

  it('treats a linked pickup point as belonging to the seller', async () => {
    const owner = await seedSeller();
    const member = await seedSeller();
    const point = await seedPoint(owner.id);

    await db.insert(schema.sellerPickupPoints).values({
      sellerAccountId: member.id,
      pickupPointId: point.id,
      permissionConfirmedAt: new Date(),
      confirmedBy: 'fake_user_zee',
      evidenceNote: 'shared berth',
    });

    await expect(repo.pickupPointBelongsToSeller(point.id, member.id)).resolves.toBe(true);
  });

  it('creates a listing with snapshots and full available grams', async () => {
    const seller = await seedSeller();
    const species = await seedSpecies();
    const vessel = await seedVessel(seller.id);
    const point = await seedPoint(seller.id);

    const row = await repo.create({
      sellerAccountId: seller.id,
      vesselId: vessel.id,
      speciesId: species.id,
      pickupPointId: point.id,
      content: content(),
      display: displayCtx(),
    });

    expect(row.status).toBe('draft');
    expect(row.availableGrams).toBe(20_000);
    expect(row.pricePerKgCents).toBe(4500n);
    expect(row.displaySellerName).toBe('IT Fisher');
    expect(row.displayVesselName).toBe('Samurai II');
    expect(row.displayBoatMark).toBe('BM-123');
    expect(row.displaySpeciesName).toBe('Snapper');
    expect(row.isShare).toBe(false);
    expect(row.deliveryZoneId).toBeNull();
  });

  it('paginates seller listings newest-first with a keyset cursor and status filter', async () => {
    const seller = await seedSeller();
    const other = await seedSeller();
    const species = await seedSpecies();
    const vessel = await seedVessel(seller.id);
    const point = await seedPoint(seller.id);

    async function createListing(
      status: 'draft' | 'published',
      createdAt: Date,
    ): Promise<{ id: string; createdAt: Date; status: 'draft' | 'published' }> {
      const row = await repo.create({
        sellerAccountId: seller.id,
        vesselId: vessel.id,
        speciesId: species.id,
        pickupPointId: point.id,
        content: content(),
        display: displayCtx(),
      });
      await db
        .update(schema.listings)
        .set({ status, createdAt })
        .where(eq(schema.listings.id, row.id));
      return { id: row.id, createdAt, status };
    }

    const oldest = await createListing('draft', new Date('2026-11-10T00:00:00.000Z'));
    const middle = await createListing('draft', new Date('2026-11-15T00:00:00.000Z'));
    const newest = await createListing('published', new Date('2026-11-20T00:00:00.000Z'));

    const page1 = await repo.listBySeller(seller.id, {
      status: undefined,
      after: undefined,
      limit: 2,
    });
    expect(page1.hasMore).toBe(true);
    expect(page1.listings.map((row) => row.id)).toEqual([newest.id, middle.id]);

    const last = page1.listings[page1.listings.length - 1];
    if (last === undefined) {
      throw new Error('expected a last row');
    }
    const page2 = await repo.listBySeller(seller.id, {
      status: undefined,
      after: { createdAt: last.createdAt, id: last.id },
      limit: 2,
    });
    expect(page2.hasMore).toBe(false);
    expect(page2.listings.map((row) => row.id)).toEqual([oldest.id]);

    const published = await repo.listBySeller(seller.id, {
      status: 'published',
      after: undefined,
      limit: 50,
    });
    expect(published.listings.map((row) => row.id)).toEqual([newest.id]);

    const otherList = await repo.listBySeller(other.id, {
      status: undefined,
      after: undefined,
      limit: 50,
    });
    expect(otherList.listings).toHaveLength(0);
  });

  it('feeds only published listings with stock, newest first', async () => {
    const seller = await seedSeller();
    const species = await seedSpecies();
    const vessel = await seedVessel(seller.id);
    const point = await seedPoint(seller.id);

    const newest = await repo.create({
      sellerAccountId: seller.id,
      vesselId: vessel.id,
      speciesId: species.id,
      pickupPointId: point.id,
      content: content(),
      display: displayCtx(),
    });
    await db
      .update(schema.listings)
      .set({ status: 'published' })
      .where(eq(schema.listings.id, newest.id));
    const soldOut = await repo.create({
      sellerAccountId: seller.id,
      vesselId: vessel.id,
      speciesId: species.id,
      pickupPointId: point.id,
      content: content(),
      display: displayCtx(),
    });
    await db
      .update(schema.listings)
      .set({
        status: 'published',
        availableGrams: 0,
        createdAt: new Date('2026-11-21T00:00:00.000Z'),
      })
      .where(eq(schema.listings.id, soldOut.id));

    const page = await repo.listPublished({ after: undefined, limit: 50 });
    expect(page.listings.map((row) => row.id)).toEqual([newest.id]);
  });

  it('returns the published detail with seller bio and species notes, hiding drafts', async () => {
    const seller = await seedSeller({ bio: 'Family-run since 1987' });
    const species = await seedSpecies({ handlingNote: 'Keep chilled', cookingTip: 'Best grilled' });
    const vessel = await seedVessel(seller.id);
    const point = await seedPoint(seller.id);

    const published = await repo.create({
      sellerAccountId: seller.id,
      vesselId: vessel.id,
      speciesId: species.id,
      pickupPointId: point.id,
      content: content(),
      display: displayCtx(),
    });
    await db
      .update(schema.listings)
      .set({ status: 'published' })
      .where(eq(schema.listings.id, published.id));

    const detail = await repo.getPublishedDetail(published.id);
    expect(detail?.listing.id).toBe(published.id);
    expect(detail?.bio).toBe('Family-run since 1987');
    expect(detail?.handlingNote).toBe('Keep chilled');
    expect(detail?.cookingTip).toBe('Best grilled');

    const draft = await repo.create({
      sellerAccountId: seller.id,
      vesselId: vessel.id,
      speciesId: species.id,
      pickupPointId: point.id,
      content: content(),
      display: displayCtx(),
    });
    await expect(repo.getPublishedDetail(draft.id)).resolves.toBeUndefined();
  });

  it('returns the photo key of a published listing only', async () => {
    const seller = await seedSeller();
    const species = await seedSpecies();
    const vessel = await seedVessel(seller.id);
    const point = await seedPoint(seller.id);
    const photoKey = `listings/${randomUUID()}.jpg`;

    const published = await repo.create({
      sellerAccountId: seller.id,
      vesselId: vessel.id,
      speciesId: species.id,
      pickupPointId: point.id,
      content: content({ photoKey }),
      display: displayCtx(),
    });
    await db
      .update(schema.listings)
      .set({ status: 'published' })
      .where(eq(schema.listings.id, published.id));

    await expect(repo.getPublishedPhotoKey(published.id)).resolves.toBe(photoKey);

    const draft = await repo.create({
      sellerAccountId: seller.id,
      vesselId: vessel.id,
      speciesId: species.id,
      pickupPointId: point.id,
      content: content(),
      display: displayCtx(),
    });
    await expect(repo.getPublishedPhotoKey(draft.id)).resolves.toBeUndefined();
    await expect(repo.getPublishedPhotoKey(randomUUID())).resolves.toBeUndefined();
  });

  it('hides published listings when the seller is paused (A-01)', async () => {
    const seller = await seedSeller();
    const species = await seedSpecies();
    const vessel = await seedVessel(seller.id);
    const point = await seedPoint(seller.id);
    const photoKey = `listings/${randomUUID()}.jpg`;

    const published = await repo.create({
      sellerAccountId: seller.id,
      vesselId: vessel.id,
      speciesId: species.id,
      pickupPointId: point.id,
      content: content({ photoKey }),
      display: displayCtx(),
    });
    await db
      .update(schema.listings)
      .set({ status: 'published' })
      .where(eq(schema.listings.id, published.id));

    await expect(repo.getPublishedDetail(published.id)).resolves.toBeDefined();
    await expect(repo.getPublishedPhotoKey(published.id)).resolves.toBe(photoKey);

    await db
      .update(schema.sellerAccounts)
      .set({ status: 'paused' })
      .where(eq(schema.sellerAccounts.id, seller.id));

    const page = await repo.listPublished({ after: undefined, limit: 50 });
    expect(page.listings.map((row) => row.id)).not.toContain(published.id);
    await expect(repo.getPublishedDetail(published.id)).resolves.toBeUndefined();
    await expect(repo.getPublishedPhotoKey(published.id)).resolves.toBeUndefined();
  });

  it('hides published listings when the pickup point is inactive or unlinked (A-01)', async () => {
    const seller = await seedSeller();
    const other = await seedSeller();
    const species = await seedSpecies();
    const vessel = await seedVessel(seller.id);
    // Proposed by another seller and only linked to ours through a
    // seller_pickup_points row, so unlinking removes it from the catalogue.
    const point = await seedPoint(other.id);
    const link = inserted(
      await db
        .insert(schema.sellerPickupPoints)
        .values({
          sellerAccountId: seller.id,
          pickupPointId: point.id,
          permissionConfirmedAt: new Date('2026-11-20T00:00:00.000Z'),
          confirmedBy: 'fake_user_zee',
        })
        .returning({ id: schema.sellerPickupPoints.id }),
    );

    const published = await repo.create({
      sellerAccountId: seller.id,
      vesselId: vessel.id,
      speciesId: species.id,
      pickupPointId: point.id,
      content: content(),
      display: displayCtx(),
    });
    await db
      .update(schema.listings)
      .set({ status: 'published' })
      .where(eq(schema.listings.id, published.id));

    await expect(repo.getPublishedDetail(published.id)).resolves.toBeDefined();

    await db.delete(schema.sellerPickupPoints).where(eq(schema.sellerPickupPoints.id, link.id));
    await expect(repo.getPublishedDetail(published.id)).resolves.toBeUndefined();

    await db.insert(schema.sellerPickupPoints).values({
      sellerAccountId: seller.id,
      pickupPointId: point.id,
      permissionConfirmedAt: new Date('2026-11-20T00:00:00.000Z'),
      confirmedBy: 'fake_user_zee',
    });
    await db
      .update(schema.pickupPoints)
      .set({ status: 'inactive' })
      .where(eq(schema.pickupPoints.id, point.id));

    const page = await repo.listPublished({ after: undefined, limit: 50 });
    expect(page.listings.map((row) => row.id)).not.toContain(published.id);
    await expect(repo.getPublishedPhotoKey(published.id)).resolves.toBeUndefined();
  });

  it('updates draft content conditionally and resets available grams', async () => {
    const seller = await seedSeller();
    const species = await seedSpecies();
    const otherSpecies = await seedSpecies();
    const vessel = await seedVessel(seller.id);
    const point = await seedPoint(seller.id);

    const row = await repo.create({
      sellerAccountId: seller.id,
      vesselId: vessel.id,
      speciesId: species.id,
      pickupPointId: point.id,
      content: content(),
      display: displayCtx(),
    });

    const before = new Date('2026-11-21T00:00:00.000Z');
    await db
      .update(schema.listings)
      .set({ updatedAt: before })
      .where(eq(schema.listings.id, row.id));

    const updated = await repo.updateContent(row.id, seller.id, {
      vesselId: vessel.id,
      speciesId: otherSpecies.id,
      pickupPointId: point.id,
      content: content({ totalGrams: 10_000, minGrams: 500, area: 'Stradbroke' }),
      display: displayCtx(),
    });
    expect(updated?.totalGrams).toBe(10_000);
    expect(updated?.availableGrams).toBe(10_000);
    expect(updated?.speciesId).toBe(otherSpecies.id);
    expect(updated?.area).toBe('Stradbroke');
    if (updated === undefined) {
      throw new Error('expected updated row');
    }
    expect(updated.updatedAt.getTime()).toBeGreaterThan(before.getTime());

    await db
      .update(schema.listings)
      .set({ status: 'published' })
      .where(eq(schema.listings.id, row.id));
    const refused = await repo.updateContent(row.id, seller.id, {
      vesselId: vessel.id,
      speciesId: species.id,
      pickupPointId: point.id,
      content: content(),
      display: displayCtx(),
    });
    expect(refused).toBeUndefined();

    const foreign = await repo.updateContent(row.id, randomUUID(), {
      vesselId: vessel.id,
      speciesId: species.id,
      pickupPointId: point.id,
      content: content(),
      display: displayCtx(),
    });
    expect(foreign).toBeUndefined();
  });

  it('moves status conditionally for the owning seller only', async () => {
    const seller = await seedSeller();
    const other = await seedSeller();
    const species = await seedSpecies();
    const vessel = await seedVessel(seller.id);
    const point = await seedPoint(seller.id);

    const row = await repo.create({
      sellerAccountId: seller.id,
      vesselId: vessel.id,
      speciesId: species.id,
      pickupPointId: point.id,
      content: content(),
      display: displayCtx(),
    });

    const before = new Date('2026-11-21T00:00:00.000Z');
    await db
      .update(schema.listings)
      .set({ updatedAt: before })
      .where(eq(schema.listings.id, row.id));

    const published = await repo.transitionStatus(row.id, seller.id, 'draft', 'published');
    expect(published?.status).toBe('published');
    if (published === undefined) {
      throw new Error('expected transitioned row');
    }
    expect(published.updatedAt.getTime()).toBeGreaterThan(before.getTime());

    const stale = await repo.transitionStatus(row.id, seller.id, 'draft', 'published');
    expect(stale).toBeUndefined();

    const foreign = await repo.transitionStatus(row.id, other.id, 'published', 'closed');
    expect(foreign).toBeUndefined();

    const persisted = await repo.getOwnedById(row.id, seller.id);
    expect(persisted?.status).toBe('published');
  });

  it('lets exactly one of two concurrent listing transitions win (A-03)', async () => {
    const seller = await seedSeller();
    const species = await seedSpecies();
    const vessel = await seedVessel(seller.id);
    const point = await seedPoint(seller.id);

    const row = await repo.create({
      sellerAccountId: seller.id,
      vesselId: vessel.id,
      speciesId: species.id,
      pickupPointId: point.id,
      content: content(),
      display: displayCtx(),
    });

    const results = await Promise.all([
      repo.transitionStatus(row.id, seller.id, 'draft', 'published'),
      repo.transitionStatus(row.id, seller.id, 'draft', 'cancelled'),
    ]);
    const winners = results.filter((result) => result !== undefined);
    expect(winners).toHaveLength(1);

    const persisted = await repo.getOwnedById(row.id, seller.id);
    expect(persisted?.status).toBe(winners[0]?.status);
  });

  it('resolves the publish context with symbols, statuses and linkage', async () => {
    const seller = await seedSeller({ status: 'approved' });
    const other = await seedSeller();
    const species = await seedSpecies({ symbol: 'L1' });
    const vessel = await seedVessel(seller.id);
    const point = await seedPoint(seller.id);

    const row = await repo.create({
      sellerAccountId: seller.id,
      vesselId: vessel.id,
      speciesId: species.id,
      pickupPointId: point.id,
      content: content(),
      display: displayCtx(),
    });

    const context = await repo.getPublishContext(row.id, seller.id);
    expect(context).toEqual({
      sellerStatus: 'approved',
      vesselSymbols: ['L1'],
      speciesSymbol: 'L1',
      pickupPointStatus: 'approved',
      pickupPointLinked: true,
    });

    await expect(repo.getPublishContext(row.id, other.id)).resolves.toBeUndefined();
    await expect(repo.getPublishContext(randomUUID(), seller.id)).resolves.toBeUndefined();
  });

  it('reports an unlinked and an unapproved pickup point in the publish context', async () => {
    const seller = await seedSeller();
    const other = await seedSeller();
    const species = await seedSpecies({ symbol: 'L1' });
    const vessel = await seedVessel(seller.id);
    const unlinked = await seedPoint(other.id);
    const proposed = await seedPoint(seller.id, { status: 'proposed' });

    const onUnlinked = await repo.create({
      sellerAccountId: seller.id,
      vesselId: vessel.id,
      speciesId: species.id,
      pickupPointId: unlinked.id,
      content: content(),
      display: displayCtx(),
    });
    expect(await repo.getPublishContext(onUnlinked.id, seller.id)).toMatchObject({
      pickupPointStatus: 'approved',
      pickupPointLinked: false,
    });

    const onProposed = await repo.create({
      sellerAccountId: seller.id,
      vesselId: vessel.id,
      speciesId: species.id,
      pickupPointId: proposed.id,
      content: content(),
      display: displayCtx(),
    });
    expect(await repo.getPublishContext(onProposed.id, seller.id)).toMatchObject({
      pickupPointStatus: 'proposed',
      pickupPointLinked: true,
    });
  });

  it('counts a shared pickup point link (seller_pickup_points) as linked', async () => {
    const owner = await seedSeller();
    const member = await seedSeller();
    const species = await seedSpecies({ symbol: 'L1' });
    const vessel = await seedVessel(member.id);
    const point = await seedPoint(owner.id);

    await db.insert(schema.sellerPickupPoints).values({
      sellerAccountId: member.id,
      pickupPointId: point.id,
      permissionConfirmedAt: new Date(),
      confirmedBy: 'fake_user_zee',
      evidenceNote: 'shared berth',
    });

    const row = await repo.create({
      sellerAccountId: member.id,
      vesselId: vessel.id,
      speciesId: species.id,
      pickupPointId: point.id,
      content: content(),
      display: displayCtx(),
    });

    expect(await repo.getPublishContext(row.id, member.id)).toMatchObject({
      pickupPointLinked: true,
    });
  });

  it('updates only the seller-editable profile fields', async () => {
    const seller = await seedSeller();
    const before = new Date('2026-11-21T00:00:00.000Z');
    await db
      .update(schema.sellerAccounts)
      .set({ updatedAt: before })
      .where(eq(schema.sellerAccounts.id, seller.id));

    const updated = await profileRepo.updateProfile(seller.id, {
      displayName: 'New Display',
      tradingName: 'New Trading',
      boatName: 'New Boat',
      port: 'Manly',
      primaryMethod: 'net',
      bio: 'New bio',
    });
    expect(updated?.displayName).toBe('New Display');
    expect(updated?.primaryMethod).toBe('net');
    // F-1: the founder-set D-LC policy is untouched by a profile update.
    expect(updated?.cancelPenaltyCents).toBe(1000n);
    expect(updated?.abn).toBe(seller.abn);
    expect(updated?.legalName).toBe(seller.legalName);
    if (updated === undefined) {
      throw new Error('expected updated row');
    }
    expect(updated.updatedAt.getTime()).toBeGreaterThan(before.getTime());

    const fetched = await profileRepo.getProfile(seller.id);
    expect(fetched?.port).toBe('Manly');
    await expect(profileRepo.getProfile(randomUUID())).resolves.toBeUndefined();
  });
});
