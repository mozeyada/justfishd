import type { ListingStatus, PickupPointStatus, SellerStatus } from '@justfishd/domain';
import { and, desc, eq, gt, or, sql } from 'drizzle-orm';

import type { Db } from '../db/client.js';
import {
  listings,
  pickupPoints,
  sellerAccounts,
  sellerPickupPoints,
  species,
  vessels,
} from '../db/schema.js';

export type ListingRow = typeof listings.$inferSelect;

export interface ListingListOptions {
  status: ListingStatus | undefined;
  after: { createdAt: Date; id: string } | undefined;
  limit: number;
}

export interface ListingContentInput {
  totalGrams: number;
  minGrams: number;
  pricePerKgCents: bigint;
  caughtAt: Date;
  method: 'line' | 'net' | 'other';
  port: string | null;
  area: string;
  sizeNote: string | null;
  photoKey: string;
  pickupWindowStart: Date;
  pickupWindowEnd: Date;
}

export interface ListingDisplayContext {
  displaySellerName: string;
  displayBoatName: string | null;
  displayVesselName: string;
  displayBoatMark: string;
  displaySpeciesName: string;
  displayPickupPointName: string;
  displayPickupPointAddress: string;
}

export interface PublicListingDetailRow {
  listing: ListingRow;
  bio: string | null;
  handlingNote: string | null;
  cookingTip: string | null;
}

export interface ListingPublishContext {
  sellerStatus: SellerStatus;
  vesselSymbols: string[];
  speciesSymbol: string | null;
  pickupPointStatus: PickupPointStatus;
  pickupPointLinked: boolean;
}

// §5.3: a listing's pickup point must be approved and linked to that seller
// (proposer or confirmed link row). Public queries enforce this together
// with seller approval, so pausing a seller or deactivating/unlinking a
// point removes its listings from the catalogue (audit A-01).
const pointLinkedToSeller = sql<boolean>`(${pickupPoints.proposedBySellerAccountId} = ${listings.sellerAccountId} OR EXISTS (SELECT 1 FROM ${sellerPickupPoints} WHERE ${sellerPickupPoints.pickupPointId} = ${pickupPoints.id} AND ${sellerPickupPoints.sellerAccountId} = ${listings.sellerAccountId}))`;

export class ListingRepository {
  constructor(private readonly db: Db) {}

  async vesselBelongsToSeller(vesselId: string, sellerAccountId: string): Promise<boolean> {
    const rows = await this.db
      .select({ id: vessels.id })
      .from(vessels)
      .where(and(eq(vessels.id, vesselId), eq(vessels.sellerAccountId, sellerAccountId)))
      .limit(1);
    return rows.length > 0;
  }

  // A listing may only use a point the seller proposed or is linked to
  // (§5.3); approved-status gating is the TB.5 publish check.
  async pickupPointBelongsToSeller(
    pickupPointId: string,
    sellerAccountId: string,
  ): Promise<boolean> {
    const rows = await this.db
      .select({ id: pickupPoints.id })
      .from(pickupPoints)
      .leftJoin(
        sellerPickupPoints,
        and(
          eq(sellerPickupPoints.pickupPointId, pickupPoints.id),
          eq(sellerPickupPoints.sellerAccountId, sellerAccountId),
        ),
      )
      .where(
        and(
          eq(pickupPoints.id, pickupPointId),
          or(
            eq(pickupPoints.proposedBySellerAccountId, sellerAccountId),
            eq(sellerPickupPoints.sellerAccountId, sellerAccountId),
          ),
        ),
      )
      .limit(1);
    return rows.length > 0;
  }

  async speciesActive(speciesId: string): Promise<boolean> {
    const rows = await this.db
      .select({ id: species.id })
      .from(species)
      .where(and(eq(species.id, speciesId), eq(species.active, true)))
      .limit(1);
    return rows.length > 0;
  }

  // Display snapshots (§5.1): captured at creation and on draft edits so
  // published catalogue rows keep showing what the buyer saw.
  async getDisplayContext(input: {
    sellerAccountId: string;
    vesselId: string;
    speciesId: string;
    pickupPointId: string;
  }): Promise<ListingDisplayContext | undefined> {
    const rows = await this.db
      .select({
        displaySellerName: sellerAccounts.displayName,
        displayBoatName: sellerAccounts.boatName,
        displayVesselName: vessels.name,
        displayBoatMark: vessels.boatMark,
        displaySpeciesName: species.name,
        displayPickupPointName: pickupPoints.name,
        displayPickupPointAddress: pickupPoints.address,
      })
      .from(sellerAccounts)
      .innerJoin(vessels, eq(vessels.id, input.vesselId))
      .innerJoin(species, eq(species.id, input.speciesId))
      .innerJoin(pickupPoints, eq(pickupPoints.id, input.pickupPointId))
      .where(eq(sellerAccounts.id, input.sellerAccountId))
      .limit(1);
    return rows[0];
  }

  // TB.5 publish context: ownership-pinned by the listing's own seller id, so
  // a foreign listing never yields context. Linkage means the seller proposed
  // the point or holds a confirmed link to it.
  async getPublishContext(
    listingId: string,
    sellerAccountId: string,
  ): Promise<ListingPublishContext | undefined> {
    const rows = await this.db
      .select({
        sellerStatus: sellerAccounts.status,
        vesselSymbols: vessels.permittedSymbols,
        speciesSymbol: species.symbol,
        pickupPointStatus: pickupPoints.status,
        pickupPointLinked: sql<boolean>`${pickupPoints.proposedBySellerAccountId} = ${sellerAccountId} OR EXISTS (SELECT 1 FROM ${sellerPickupPoints} WHERE ${sellerPickupPoints.pickupPointId} = ${pickupPoints.id} AND ${sellerPickupPoints.sellerAccountId} = ${sellerAccountId})`,
      })
      .from(listings)
      .innerJoin(sellerAccounts, eq(sellerAccounts.id, listings.sellerAccountId))
      .innerJoin(vessels, eq(vessels.id, listings.vesselId))
      .innerJoin(species, eq(species.id, listings.speciesId))
      .innerJoin(pickupPoints, eq(pickupPoints.id, listings.pickupPointId))
      .where(and(eq(listings.id, listingId), eq(listings.sellerAccountId, sellerAccountId)))
      .limit(1);
    return rows[0];
  }

  async create(input: {
    sellerAccountId: string;
    vesselId: string;
    speciesId: string;
    pickupPointId: string;
    content: ListingContentInput;
    display: ListingDisplayContext;
  }): Promise<ListingRow> {
    const rows = await this.db
      .insert(listings)
      .values({
        sellerAccountId: input.sellerAccountId,
        vesselId: input.vesselId,
        speciesId: input.speciesId,
        pickupPointId: input.pickupPointId,
        totalGrams: input.content.totalGrams,
        availableGrams: input.content.totalGrams,
        minGrams: input.content.minGrams,
        pricePerKgCents: input.content.pricePerKgCents,
        caughtAt: input.content.caughtAt,
        method: input.content.method,
        port: input.content.port,
        area: input.content.area,
        sizeNote: input.content.sizeNote,
        photoKey: input.content.photoKey,
        pickupWindowStart: input.content.pickupWindowStart,
        pickupWindowEnd: input.content.pickupWindowEnd,
        displaySellerName: input.display.displaySellerName,
        displayBoatName: input.display.displayBoatName,
        displayVesselName: input.display.displayVesselName,
        displayBoatMark: input.display.displayBoatMark,
        displaySpeciesName: input.display.displaySpeciesName,
        displayPickupPointName: input.display.displayPickupPointName,
        displayPickupPointAddress: input.display.displayPickupPointAddress,
      })
      .returning();
    const row = rows[0];
    if (row === undefined) {
      throw new Error('expected inserted listing row');
    }
    return row;
  }

  async listBySeller(
    sellerAccountId: string,
    options: ListingListOptions,
  ): Promise<{ listings: ListingRow[]; hasMore: boolean }> {
    const rows = await this.db
      .select()
      .from(listings)
      .where(
        and(
          eq(listings.sellerAccountId, sellerAccountId),
          options.status === undefined ? undefined : eq(listings.status, options.status),
          options.after === undefined
            ? undefined
            : sql`(${listings.createdAt}, ${listings.id}) < (${options.after.createdAt.toISOString()}::timestamptz, ${options.after.id}::uuid)`,
        ),
      )
      .orderBy(desc(listings.createdAt), desc(listings.id))
      .limit(options.limit + 1);
    return { listings: rows.slice(0, options.limit), hasMore: rows.length > options.limit };
  }

  // Public feed: published listings with remaining stock, from approved
  // sellers whose pickup point is still approved and linked to them.
  async listPublished(options: {
    after: { createdAt: Date; id: string } | undefined;
    limit: number;
  }): Promise<{ listings: ListingRow[]; hasMore: boolean }> {
    const rows = await this.db
      .select()
      .from(listings)
      .innerJoin(sellerAccounts, eq(listings.sellerAccountId, sellerAccounts.id))
      .innerJoin(pickupPoints, eq(listings.pickupPointId, pickupPoints.id))
      .where(
        and(
          eq(listings.status, 'published'),
          gt(listings.availableGrams, 0),
          eq(sellerAccounts.status, 'approved'),
          eq(pickupPoints.status, 'approved'),
          pointLinkedToSeller,
          options.after === undefined
            ? undefined
            : sql`(${listings.createdAt}, ${listings.id}) < (${options.after.createdAt.toISOString()}::timestamptz, ${options.after.id}::uuid)`,
        ),
      )
      .orderBy(desc(listings.createdAt), desc(listings.id))
      .limit(options.limit + 1);
    return {
      listings: rows.slice(0, options.limit).map((row) => row.listings),
      hasMore: rows.length > options.limit,
    };
  }

  async getOwnedById(id: string, sellerAccountId: string): Promise<ListingRow | undefined> {
    const rows = await this.db
      .select()
      .from(listings)
      .where(and(eq(listings.id, id), eq(listings.sellerAccountId, sellerAccountId)))
      .limit(1);
    return rows[0];
  }

  async getPublishedDetail(id: string): Promise<PublicListingDetailRow | undefined> {
    const rows = await this.db
      .select({
        listing: listings,
        bio: sellerAccounts.bio,
        handlingNote: species.handlingNote,
        cookingTip: species.cookingTip,
      })
      .from(listings)
      .innerJoin(sellerAccounts, eq(listings.sellerAccountId, sellerAccounts.id))
      .innerJoin(species, eq(listings.speciesId, species.id))
      .innerJoin(pickupPoints, eq(listings.pickupPointId, pickupPoints.id))
      .where(
        and(
          eq(listings.id, id),
          eq(listings.status, 'published'),
          eq(sellerAccounts.status, 'approved'),
          eq(pickupPoints.status, 'approved'),
          pointLinkedToSeller,
        ),
      )
      .limit(1);
    return rows[0];
  }

  async getPublishedPhotoKey(id: string): Promise<string | undefined> {
    const rows = await this.db
      .select({ photoKey: listings.photoKey })
      .from(listings)
      .innerJoin(sellerAccounts, eq(listings.sellerAccountId, sellerAccounts.id))
      .innerJoin(pickupPoints, eq(listings.pickupPointId, pickupPoints.id))
      .where(
        and(
          eq(listings.id, id),
          eq(listings.status, 'published'),
          eq(sellerAccounts.status, 'approved'),
          eq(pickupPoints.status, 'approved'),
          pointLinkedToSeller,
        ),
      )
      .limit(1);
    return rows[0]?.photoKey;
  }

  // Draft-only content edit: the conditional status pin makes concurrent
  // publish/edit races fail one side. References move with the content;
  // available grams reset to the new total (drafts carry no reservations).
  async updateContent(
    id: string,
    sellerAccountId: string,
    input: {
      vesselId: string;
      speciesId: string;
      pickupPointId: string;
      content: ListingContentInput;
      display: ListingDisplayContext;
    },
  ): Promise<ListingRow | undefined> {
    const rows = await this.db
      .update(listings)
      .set({
        vesselId: input.vesselId,
        speciesId: input.speciesId,
        pickupPointId: input.pickupPointId,
        totalGrams: input.content.totalGrams,
        availableGrams: input.content.totalGrams,
        minGrams: input.content.minGrams,
        pricePerKgCents: input.content.pricePerKgCents,
        caughtAt: input.content.caughtAt,
        method: input.content.method,
        port: input.content.port,
        area: input.content.area,
        sizeNote: input.content.sizeNote,
        photoKey: input.content.photoKey,
        pickupWindowStart: input.content.pickupWindowStart,
        pickupWindowEnd: input.content.pickupWindowEnd,
        displaySellerName: input.display.displaySellerName,
        displayBoatName: input.display.displayBoatName,
        displayVesselName: input.display.displayVesselName,
        displayBoatMark: input.display.displayBoatMark,
        displaySpeciesName: input.display.displaySpeciesName,
        displayPickupPointName: input.display.displayPickupPointName,
        displayPickupPointAddress: input.display.displayPickupPointAddress,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(listings.id, id),
          eq(listings.sellerAccountId, sellerAccountId),
          eq(listings.status, 'draft'),
        ),
      )
      .returning();
    return rows[0];
  }

  async transitionStatus(
    id: string,
    sellerAccountId: string,
    from: ListingStatus,
    to: ListingStatus,
  ): Promise<ListingRow | undefined> {
    const rows = await this.db
      .update(listings)
      .set({ status: to, updatedAt: new Date() })
      .where(
        and(
          eq(listings.id, id),
          eq(listings.sellerAccountId, sellerAccountId),
          eq(listings.status, from),
        ),
      )
      .returning();
    return rows[0];
  }
}
