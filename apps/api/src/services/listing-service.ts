import { evaluatePublishEligibility, PHOTO_SIGNED_URL_TTL_SECONDS } from '@justfishd/domain';
import type { ListingStatus, Role, SellerDocumentKind } from '@justfishd/domain';
import {
  AppError,
  type ListingBody,
  type ListingSummary,
  type PublicListingDetail,
  type PublicListingListResponse,
  type PublicListingSummary,
  type SellerListingListQuery,
  type SellerListingListResponse,
} from '@justfishd/contracts';

import type { AuditAction, AuditWriterPort } from '../ports/audit-writer.js';
import type { StorageProviderPort } from '../ports/storage-provider.js';
import type {
  ListingDisplayContext,
  ListingPublishContext,
  ListingRow,
  PublicListingDetailRow,
} from '../repositories/listing-repository.js';

export interface ListingActor {
  userId: string;
  email: string;
  role: Role;
}

// Seller-account resolution for listing routes: any-status ownership so a
// paused seller can still manage (cancel/close/list) their own listings;
// publish stays blocked by the TB.5 eligibility check on seller status.
export interface SellerAccountResolverPort {
  getSellerAccountIdByUser(userId: string): Promise<string | undefined>;
  getSellerAccountIdByUserAnyStatus(userId: string): Promise<string | undefined>;
}

export interface SellerDocumentRepositoryPort {
  listBySeller(
    sellerAccountId: string,
  ): Promise<Array<{ kind: SellerDocumentKind; validUntil: Date }>>;
}

export interface ListingRepositoryPort {
  vesselBelongsToSeller(vesselId: string, sellerAccountId: string): Promise<boolean>;
  pickupPointBelongsToSeller(pickupPointId: string, sellerAccountId: string): Promise<boolean>;
  speciesActive(speciesId: string): Promise<boolean>;
  getDisplayContext(input: {
    sellerAccountId: string;
    vesselId: string;
    speciesId: string;
    pickupPointId: string;
  }): Promise<ListingDisplayContext | undefined>;
  create(input: {
    sellerAccountId: string;
    vesselId: string;
    speciesId: string;
    pickupPointId: string;
    content: ListingContent;
    display: ListingDisplayContext;
  }): Promise<ListingRow>;
  listBySeller(
    sellerAccountId: string,
    options: ListingListOptions,
  ): Promise<{ listings: ListingRow[]; hasMore: boolean }>;
  listPublished(options: {
    after: { createdAt: Date; id: string } | undefined;
    limit: number;
  }): Promise<{ listings: ListingRow[]; hasMore: boolean }>;
  getOwnedById(id: string, sellerAccountId: string): Promise<ListingRow | undefined>;
  getPublishedDetail(id: string): Promise<PublicListingDetailRow | undefined>;
  getPublishedPhotoKey(id: string): Promise<string | undefined>;
  getPublishContext(
    listingId: string,
    sellerAccountId: string,
  ): Promise<ListingPublishContext | undefined>;
  updateContent(
    id: string,
    sellerAccountId: string,
    input: {
      vesselId: string;
      speciesId: string;
      pickupPointId: string;
      content: ListingContent;
      display: ListingDisplayContext;
    },
  ): Promise<ListingRow | undefined>;
  transitionStatus(
    id: string,
    sellerAccountId: string,
    from: ListingStatus,
    to: ListingStatus,
  ): Promise<ListingRow | undefined>;
}

export interface ListingContent {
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

export interface ListingListOptions {
  status: ListingStatus | undefined;
  after: { createdAt: Date; id: string } | undefined;
  limit: number;
}

export interface ListingServicePort {
  create(userId: string, body: ListingBody): Promise<ListingSummary>;
  listOwn(userId: string, query: SellerListingListQuery): Promise<SellerListingListResponse>;
  update(userId: string, listingId: string, body: ListingBody): Promise<ListingSummary>;
  publish(
    actor: ListingActor,
    listingId: string,
    requestId: string,
    ip: string,
    target: string,
  ): Promise<ListingSummary>;
  close(
    actor: ListingActor,
    listingId: string,
    requestId: string,
    ip: string,
    target: string,
  ): Promise<ListingSummary>;
  cancel(
    actor: ListingActor,
    listingId: string,
    reason: string,
    requestId: string,
    ip: string,
    target: string,
  ): Promise<ListingSummary>;
  listPublic(query: {
    cursor: string | undefined;
    limit: number;
  }): Promise<PublicListingListResponse>;
  getPublic(listingId: string): Promise<PublicListingDetail>;
  getPublicPhotoUrl(listingId: string): Promise<string>;
}

function encodeCursor(row: ListingRow): string {
  return `${row.createdAt.toISOString()}|${row.id}`;
}

function decodeCursor(raw: string): { createdAt: Date; id: string } | undefined {
  const parts = raw.split('|');
  if (parts.length !== 2) {
    return undefined;
  }
  const iso = parts[0];
  const id = parts[1];
  if (iso === undefined || id === undefined || id === '') {
    return undefined;
  }
  const createdAt = new Date(iso);
  if (Number.isNaN(createdAt.getTime())) {
    return undefined;
  }
  return { createdAt, id };
}

function toContent(body: ListingBody): ListingContent {
  return {
    totalGrams: body.totalGrams,
    minGrams: body.minGrams,
    pricePerKgCents: BigInt(body.pricePerKgCents),
    caughtAt: new Date(body.caughtAt),
    method: body.method,
    port: body.port,
    area: body.area,
    sizeNote: body.sizeNote,
    photoKey: body.photoKey,
    pickupWindowStart: new Date(body.pickupWindowStart),
    pickupWindowEnd: new Date(body.pickupWindowEnd),
  };
}

function toSummary(row: ListingRow): ListingSummary {
  return {
    id: row.id,
    status: row.status,
    speciesId: row.speciesId,
    speciesName: row.displaySpeciesName,
    totalGrams: row.totalGrams,
    availableGrams: row.availableGrams,
    minGrams: row.minGrams,
    pricePerKgCents: Number(row.pricePerKgCents),
    caughtAt: row.caughtAt.toISOString(),
    pickupWindowStart: row.pickupWindowStart.toISOString(),
    pickupWindowEnd: row.pickupWindowEnd.toISOString(),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toPublicSummary(row: ListingRow): PublicListingSummary {
  return {
    id: row.id,
    sellerDisplayName: row.displaySellerName,
    boatName: row.displayBoatName,
    vesselName: row.displayVesselName,
    boatMark: row.displayBoatMark,
    speciesName: row.displaySpeciesName,
    pricePerKgCents: Number(row.pricePerKgCents),
    availableGrams: row.availableGrams,
    minGrams: row.minGrams,
    sizeNote: row.sizeNote,
    pickupPointName: row.displayPickupPointName,
    pickupPointAddress: row.displayPickupPointAddress,
    pickupWindowStart: row.pickupWindowStart.toISOString(),
    pickupWindowEnd: row.pickupWindowEnd.toISOString(),
    caughtAt: row.caughtAt.toISOString(),
  };
}

export class ListingService implements ListingServicePort {
  constructor(
    private readonly repository: ListingRepositoryPort,
    private readonly auditWriter: AuditWriterPort,
    private readonly membership: SellerAccountResolverPort,
    private readonly documents: SellerDocumentRepositoryPort,
    private readonly storage: StorageProviderPort,
  ) {}

  async create(userId: string, body: ListingBody): Promise<ListingSummary> {
    const sellerAccountId = await this.resolveSellerAccountId(userId);
    await this.assertReferences(sellerAccountId, body);
    const display = await this.repository.getDisplayContext({
      sellerAccountId,
      vesselId: body.vesselId,
      speciesId: body.speciesId,
      pickupPointId: body.pickupPointId,
    });
    if (display === undefined) {
      throw new AppError('NOT_FOUND', 'Listing references not found');
    }
    const row = await this.repository.create({
      sellerAccountId,
      vesselId: body.vesselId,
      speciesId: body.speciesId,
      pickupPointId: body.pickupPointId,
      content: toContent(body),
      display,
    });
    return toSummary(row);
  }

  async listOwn(userId: string, query: SellerListingListQuery): Promise<SellerListingListResponse> {
    const sellerAccountId = await this.resolveSellerAccountId(userId);
    const after = query.cursor === undefined ? undefined : decodeCursor(query.cursor);
    if (query.cursor !== undefined && after === undefined) {
      throw new AppError('VALIDATION_FAILED', 'Invalid cursor');
    }
    const { listings, hasMore } = await this.repository.listBySeller(sellerAccountId, {
      status: query.status,
      after,
      limit: query.limit,
    });
    const last = listings[listings.length - 1];
    return {
      listings: listings.map(toSummary),
      nextCursor: hasMore && last !== undefined ? encodeCursor(last) : null,
    };
  }

  async update(userId: string, listingId: string, body: ListingBody): Promise<ListingSummary> {
    const sellerAccountId = await this.resolveSellerAccountId(userId);
    await this.assertReferences(sellerAccountId, body);
    const display = await this.repository.getDisplayContext({
      sellerAccountId,
      vesselId: body.vesselId,
      speciesId: body.speciesId,
      pickupPointId: body.pickupPointId,
    });
    if (display === undefined) {
      throw new AppError('NOT_FOUND', 'Listing references not found');
    }
    const updated = await this.repository.updateContent(listingId, sellerAccountId, {
      vesselId: body.vesselId,
      speciesId: body.speciesId,
      pickupPointId: body.pickupPointId,
      content: toContent(body),
      display,
    });
    if (updated === undefined) {
      // Either not owned, or no longer a draft (edit on published is the
      // transition error; missing listings stay hidden as 404).
      const existing = await this.repository.getOwnedById(listingId, sellerAccountId);
      if (existing === undefined) {
        throw new AppError('NOT_FOUND', 'Listing not found');
      }
      throw new AppError('INVALID_LISTING_STATUS_TRANSITION', 'Only draft listings can be edited');
    }
    return toSummary(updated);
  }

  async publish(
    actor: ListingActor,
    listingId: string,
    requestId: string,
    ip: string,
    target: string,
  ): Promise<ListingSummary> {
    // TB.5 gate: drafts pass the eligibility check before the audited
    // transition. Anything else (unknown, already published, foreign)
    // falls through to transition(), which audits the denial.
    const sellerAccountId = await this.resolveSellerAccountId(actor.userId);
    const current = await this.repository.getOwnedById(listingId, sellerAccountId);
    if (current !== undefined && current.status === 'draft') {
      await this.assertPublishEligibility(actor, listingId, sellerAccountId, requestId, ip, target);
    }
    return this.transition(
      actor,
      listingId,
      'draft',
      'published',
      'listing_published',
      requestId,
      ip,
      target,
    );
  }

  private async assertPublishEligibility(
    actor: ListingActor,
    listingId: string,
    sellerAccountId: string,
    requestId: string,
    ip: string,
    target: string,
  ): Promise<void> {
    const context = await this.repository.getPublishContext(listingId, sellerAccountId);
    if (context === undefined) {
      throw new AppError('NOT_FOUND', 'Listing not found');
    }
    const documents = await this.documents.listBySeller(sellerAccountId);
    const result = evaluatePublishEligibility({
      sellerStatus: context.sellerStatus,
      documents: documents.map((document) => ({
        kind: document.kind,
        validUntil: document.validUntil,
      })),
      vesselSymbols: context.vesselSymbols,
      speciesSymbol: context.speciesSymbol,
      pickupPointStatus: context.pickupPointStatus,
      pickupPointLinked: context.pickupPointLinked,
      now: new Date(),
    });
    if (result.allowed) {
      return;
    }

    // Fail-closed, like every transition: an audit-write failure fails the
    // request, and a refused publish is recorded with after: null.
    await this.auditWriter.write({
      actorId: actor.userId,
      actorEmail: actor.email,
      role: actor.role,
      action: 'listing_publish_blocked',
      target,
      entityType: 'listing',
      entityId: listingId,
      before: { status: 'draft' },
      after: null,
      requestId,
      ip,
      at: new Date(),
    });
    throw new AppError('PUBLISH_BLOCKED', 'Listing is not eligible to publish', {
      details: result.blockers.map((blocker) => ({
        code: blocker.code,
        kind: blocker.kind ?? null,
      })),
    });
  }

  async close(
    actor: ListingActor,
    listingId: string,
    requestId: string,
    ip: string,
    target: string,
  ): Promise<ListingSummary> {
    return this.transition(
      actor,
      listingId,
      'published',
      'closed',
      'listing_closed',
      requestId,
      ip,
      target,
    );
  }

  async cancel(
    actor: ListingActor,
    listingId: string,
    reason: string,
    requestId: string,
    ip: string,
    target: string,
  ): Promise<ListingSummary> {
    const sellerAccountId = await this.resolveSellerAccountId(actor.userId);
    const current = await this.repository.getOwnedById(listingId, sellerAccountId);
    const from = current?.status;
    // Cancellation is allowed from draft and published; anything else is
    // either terminal or not owned (both surface the same way).
    const allowed = from === 'draft' || from === 'published';

    await this.auditWriter.write({
      actorId: actor.userId,
      actorEmail: actor.email,
      role: actor.role,
      action: 'listing_cancelled',
      target,
      entityType: 'listing',
      entityId: listingId,
      before: from === undefined ? null : { status: from },
      after: allowed && from !== undefined ? { status: 'cancelled', reason } : null,
      requestId,
      ip,
      at: new Date(),
    });

    if (current === undefined) {
      throw new AppError('NOT_FOUND', 'Listing not found');
    }
    if (!allowed || from === undefined) {
      throw new AppError('INVALID_LISTING_STATUS_TRANSITION', `Cannot cancel a ${from} listing`);
    }
    const updated = await this.repository.transitionStatus(
      listingId,
      sellerAccountId,
      from,
      'cancelled',
    );
    if (updated === undefined) {
      throw new AppError(
        'INVALID_LISTING_STATUS_TRANSITION',
        `Listing status changed concurrently; expected ${from}`,
      );
    }
    return toSummary(updated);
  }

  async listPublic(query: {
    cursor: string | undefined;
    limit: number;
  }): Promise<PublicListingListResponse> {
    const after = query.cursor === undefined ? undefined : decodeCursor(query.cursor);
    if (query.cursor !== undefined && after === undefined) {
      throw new AppError('VALIDATION_FAILED', 'Invalid cursor');
    }
    const { listings, hasMore } = await this.repository.listPublished({
      after,
      limit: query.limit,
    });
    const last = listings[listings.length - 1];
    return {
      listings: listings.map(toPublicSummary),
      nextCursor: hasMore && last !== undefined ? encodeCursor(last) : null,
    };
  }

  async getPublic(listingId: string): Promise<PublicListingDetail> {
    const detail = await this.repository.getPublishedDetail(listingId);
    if (detail === undefined) {
      throw new AppError('NOT_FOUND', 'Listing not found');
    }
    const row = detail.listing;
    return {
      ...toPublicSummary(row),
      method: row.method,
      port: row.port,
      area: row.area,
      handlingNote: detail.handlingNote,
      cookingTip: detail.cookingTip,
      bio: detail.bio,
    };
  }

  async getPublicPhotoUrl(listingId: string): Promise<string> {
    // Only published listings expose photos; drafts and unknown ids are the
    // same 404 so photo presence never leaks listing state (TECH-DESIGN §9).
    const photoKey = await this.repository.getPublishedPhotoKey(listingId);
    if (photoKey === undefined) {
      throw new AppError('NOT_FOUND', 'Listing not found');
    }
    return this.storage.signedGetUrl(photoKey, PHOTO_SIGNED_URL_TTL_SECONDS);
  }

  private async transition(
    actor: ListingActor,
    listingId: string,
    from: ListingStatus,
    to: ListingStatus,
    action: AuditAction,
    requestId: string,
    ip: string,
    target: string,
  ): Promise<ListingSummary> {
    const sellerAccountId = await this.resolveSellerAccountId(actor.userId);
    const current = await this.repository.getOwnedById(listingId, sellerAccountId);
    const currentStatus = current?.status;
    const allowed = currentStatus === from;

    await this.auditWriter.write({
      actorId: actor.userId,
      actorEmail: actor.email,
      role: actor.role,
      action,
      target,
      entityType: 'listing',
      entityId: listingId,
      before: currentStatus === undefined ? null : { status: currentStatus },
      after: allowed && currentStatus !== undefined ? { status: to } : null,
      requestId,
      ip,
      at: new Date(),
    });

    if (current === undefined) {
      throw new AppError('NOT_FOUND', 'Listing not found');
    }
    if (!allowed || currentStatus === undefined) {
      throw new AppError(
        'INVALID_LISTING_STATUS_TRANSITION',
        `Cannot move a ${currentStatus} listing to ${to}`,
      );
    }
    const updated = await this.repository.transitionStatus(listingId, sellerAccountId, from, to);
    if (updated === undefined) {
      // A-06: the optimistic entry above claimed the target status; the
      // conditional update lost to a concurrent change, so record the
      // actual state in a corrective entry before failing.
      const actual = await this.repository.getOwnedById(listingId, sellerAccountId);
      await this.auditWriter.write({
        actorId: actor.userId,
        actorEmail: actor.email,
        role: actor.role,
        action,
        target,
        entityType: 'listing',
        entityId: listingId,
        before: actual === undefined ? null : { status: actual.status },
        after: null,
        requestId,
        ip,
        at: new Date(),
      });
      throw new AppError(
        'INVALID_LISTING_STATUS_TRANSITION',
        `Listing status changed concurrently; expected ${from}`,
      );
    }
    return toSummary(updated);
  }

  private async assertReferences(sellerAccountId: string, body: ListingBody): Promise<void> {
    if (!(await this.repository.vesselBelongsToSeller(body.vesselId, sellerAccountId))) {
      throw new AppError('NOT_FOUND', 'Vessel not found');
    }
    if (!(await this.repository.pickupPointBelongsToSeller(body.pickupPointId, sellerAccountId))) {
      throw new AppError('NOT_FOUND', 'Pickup point not found');
    }
    if (!(await this.repository.speciesActive(body.speciesId))) {
      throw new AppError('NOT_FOUND', 'Species not found');
    }
  }

  private async resolveSellerAccountId(userId: string): Promise<string> {
    const sellerAccountId = await this.membership.getSellerAccountIdByUserAnyStatus(userId);
    if (sellerAccountId === undefined) {
      throw new AppError('NOT_FOUND', 'Seller account not found');
    }
    return sellerAccountId;
  }
}
