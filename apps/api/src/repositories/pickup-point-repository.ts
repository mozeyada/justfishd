import type { PickupPointStatus } from '@justfishd/domain';
import { and, asc, desc, eq, or, sql } from 'drizzle-orm';

import type { Db } from '../db/client.js';
import { pickupPoints, sellerAccounts, sellerPickupPoints } from '../db/schema.js';

export type PickupPointRow = typeof pickupPoints.$inferSelect;
export type SellerPickupPointRow = typeof sellerPickupPoints.$inferSelect;

export interface PickupPointListOptions {
  status: PickupPointStatus | undefined;
  after: { createdAt: Date; id: string } | undefined;
  limit: number;
}

export interface PickupPointLinkedSellerRow {
  sellerAccountId: string;
  displayName: string;
  permissionConfirmedAt: Date;
  confirmedBy: string;
  evidenceNote: string | null;
}

export type CreateLinkResult =
  { status: 'created'; link: SellerPickupPointRow } | { status: 'duplicate' };

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'cause' in error &&
    typeof (error as { cause?: unknown }).cause === 'object' &&
    (error as { cause: { code?: string } | null }).cause !== null &&
    (error as { cause: { code?: string } }).cause.code === '23505'
  );
}

export class PickupPointRepository {
  constructor(private readonly db: Db) {}

  async createProposal(input: {
    sellerAccountId: string;
    name: string;
    address: string;
  }): Promise<PickupPointRow> {
    const rows = await this.db
      .insert(pickupPoints)
      .values({
        name: input.name,
        address: input.address,
        proposedBySellerAccountId: input.sellerAccountId,
      })
      .returning();
    const row = rows[0];
    if (row === undefined) {
      throw new Error('expected inserted pickup point row');
    }
    return row;
  }

  // The seller's own proposals and any points linked to them (a proposer is
  // linked automatically on approval, so the join covers both). The seller
  // condition lives in the JOIN's ON clause: with it in the WHERE, a proposer
  // would match every joined link row of a shared point and see duplicates.
  async listBySeller(sellerAccountId: string): Promise<PickupPointRow[]> {
    return this.db
      .select({
        id: pickupPoints.id,
        name: pickupPoints.name,
        address: pickupPoints.address,
        status: pickupPoints.status,
        proposedBySellerAccountId: pickupPoints.proposedBySellerAccountId,
        permissionEvidence: pickupPoints.permissionEvidence,
        createdAt: pickupPoints.createdAt,
        updatedAt: pickupPoints.updatedAt,
      })
      .from(pickupPoints)
      .leftJoin(
        sellerPickupPoints,
        and(
          eq(sellerPickupPoints.pickupPointId, pickupPoints.id),
          eq(sellerPickupPoints.sellerAccountId, sellerAccountId),
        ),
      )
      .where(
        or(
          eq(pickupPoints.proposedBySellerAccountId, sellerAccountId),
          eq(sellerPickupPoints.sellerAccountId, sellerAccountId),
        ),
      )
      .orderBy(desc(pickupPoints.createdAt), desc(pickupPoints.id));
  }

  async listApprovedPoints(): Promise<PickupPointRow[]> {
    return this.db
      .select()
      .from(pickupPoints)
      .where(eq(pickupPoints.status, 'approved'))
      .orderBy(asc(pickupPoints.name));
  }

  async listPoints(
    options: PickupPointListOptions,
  ): Promise<{ points: PickupPointRow[]; hasMore: boolean }> {
    const rows = await this.db
      .select()
      .from(pickupPoints)
      .where(
        and(
          options.after === undefined
            ? undefined
            : sql`(${pickupPoints.createdAt}, ${pickupPoints.id}) < (${options.after.createdAt.toISOString()}::timestamptz, ${options.after.id}::uuid)`,
          options.status === undefined ? undefined : eq(pickupPoints.status, options.status),
        ),
      )
      .orderBy(desc(pickupPoints.createdAt), desc(pickupPoints.id))
      .limit(options.limit + 1);
    return {
      points: rows.slice(0, options.limit),
      hasMore: rows.length > options.limit,
    };
  }

  async getPoint(id: string): Promise<PickupPointRow | undefined> {
    const rows = await this.db.select().from(pickupPoints).where(eq(pickupPoints.id, id));
    return rows[0];
  }

  async listLinkedSellers(pickupPointId: string): Promise<PickupPointLinkedSellerRow[]> {
    return this.db
      .select({
        sellerAccountId: sellerPickupPoints.sellerAccountId,
        displayName: sellerAccounts.displayName,
        permissionConfirmedAt: sellerPickupPoints.permissionConfirmedAt,
        confirmedBy: sellerPickupPoints.confirmedBy,
        evidenceNote: sellerPickupPoints.evidenceNote,
      })
      .from(sellerPickupPoints)
      .innerJoin(sellerAccounts, eq(sellerPickupPoints.sellerAccountId, sellerAccounts.id))
      .where(eq(sellerPickupPoints.pickupPointId, pickupPointId))
      .orderBy(asc(sellerPickupPoints.permissionConfirmedAt));
  }

  async sellerExists(id: string): Promise<boolean> {
    const rows = await this.db
      .select({ id: sellerAccounts.id })
      .from(sellerAccounts)
      .where(eq(sellerAccounts.id, id))
      .limit(1);
    return rows.length > 0;
  }

  async transitionStatus(
    id: string,
    from: PickupPointStatus,
    to: PickupPointStatus,
  ): Promise<PickupPointRow | undefined> {
    const rows = await this.db
      .update(pickupPoints)
      .set({ status: to, updatedAt: new Date() })
      .where(and(eq(pickupPoints.id, id), eq(pickupPoints.status, from)))
      .returning();
    return rows[0];
  }

  // Approval is two writes — the conditional status flip and the proposer's
  // link row — and must be atomic: an approved point is always linked to its
  // proposer (TECH-DESIGN §5.1). Returns undefined when the conditional
  // update matched no row (concurrent change), leaving no partial state.
  async approvePoint(input: {
    id: string;
    evidence: string;
    confirmedBy: string;
  }): Promise<{ point: PickupPointRow; link: SellerPickupPointRow } | undefined> {
    return this.db.transaction(async (tx) => {
      const updated = await tx
        .update(pickupPoints)
        .set({ status: 'approved', permissionEvidence: input.evidence, updatedAt: new Date() })
        .where(and(eq(pickupPoints.id, input.id), eq(pickupPoints.status, 'proposed')))
        .returning();
      const point = updated[0];
      if (point === undefined) {
        return undefined;
      }
      const links = await tx
        .insert(sellerPickupPoints)
        .values({
          sellerAccountId: point.proposedBySellerAccountId,
          pickupPointId: point.id,
          permissionConfirmedAt: new Date(),
          confirmedBy: input.confirmedBy,
          evidenceNote: null,
        })
        .returning();
      const link = links[0];
      if (link === undefined) {
        throw new Error('expected inserted pickup point link row');
      }
      return { point, link };
    });
  }

  async createLink(input: {
    sellerAccountId: string;
    pickupPointId: string;
    confirmedBy: string;
    evidenceNote: string;
  }): Promise<CreateLinkResult> {
    try {
      const rows = await this.db
        .insert(sellerPickupPoints)
        .values({
          sellerAccountId: input.sellerAccountId,
          pickupPointId: input.pickupPointId,
          permissionConfirmedAt: new Date(),
          confirmedBy: input.confirmedBy,
          evidenceNote: input.evidenceNote,
        })
        .returning();
      const link = rows[0];
      if (link === undefined) {
        throw new Error('expected inserted pickup point link row');
      }
      return { status: 'created', link };
    } catch (error) {
      // The unique (seller, point) index is the race-safe guard; the service
      // pre-check exists only to give a friendlier error earlier.
      if (isUniqueViolation(error)) {
        return { status: 'duplicate' };
      }
      throw error;
    }
  }
}
