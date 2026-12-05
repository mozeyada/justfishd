import type { PickupPointStatus, Role } from '@justfishd/domain';
import { canTransitionPickupPoint } from '@justfishd/domain';
import {
  AppError,
  type PickupPointDetail,
  type PickupPointListQuery,
  type PickupPointListResponse,
  type PickupPointPublicListResponse,
  type PickupPointSummary,
  type SellerPickupPoint,
  type SellerPickupPointListResponse,
  type SellerPickupPointProposalBody,
} from '@justfishd/contracts';

import type { AuditWriterPort } from '../ports/audit-writer.js';
import type {
  PickupPointLinkedSellerRow,
  PickupPointRow,
  SellerPickupPointRow,
} from '../repositories/pickup-point-repository.js';

export interface AdminActor {
  userId: string;
  email: string;
  role: Role;
}

// Seller-account resolution behind an approved membership (the seller pickup
// point routes resolve the session user to their account through this).
export interface SellerAccountResolverPort {
  getSellerAccountIdByUser(userId: string): Promise<string | undefined>;
}

export interface PickupPointRepositoryPort {
  createProposal(input: {
    sellerAccountId: string;
    name: string;
    address: string;
  }): Promise<PickupPointRow>;
  listBySeller(sellerAccountId: string): Promise<PickupPointRow[]>;
  listApprovedPoints(): Promise<PickupPointRow[]>;
  listPoints(options: {
    status: PickupPointStatus | undefined;
    after: { createdAt: Date; id: string } | undefined;
    limit: number;
  }): Promise<{ points: PickupPointRow[]; hasMore: boolean }>;
  getPoint(id: string): Promise<PickupPointRow | undefined>;
  listLinkedSellers(pickupPointId: string): Promise<PickupPointLinkedSellerRow[]>;
  sellerExists(id: string): Promise<boolean>;
  transitionStatus(
    id: string,
    from: PickupPointStatus,
    to: PickupPointStatus,
  ): Promise<PickupPointRow | undefined>;
  approvePoint(input: {
    id: string;
    evidence: string;
    confirmedBy: string;
  }): Promise<{ point: PickupPointRow; link: SellerPickupPointRow } | undefined>;
  createLink(input: {
    sellerAccountId: string;
    pickupPointId: string;
    confirmedBy: string;
    evidenceNote: string;
  }): Promise<{ status: 'created'; link: SellerPickupPointRow } | { status: 'duplicate' }>;
}

export interface PickupPointServicePort {
  listPublicPoints(): Promise<PickupPointPublicListResponse>;
  propose(userId: string, body: SellerPickupPointProposalBody): Promise<SellerPickupPoint>;
  listOwn(userId: string): Promise<SellerPickupPointListResponse>;
  adminList(query: PickupPointListQuery): Promise<PickupPointListResponse>;
  adminGet(pointId: string): Promise<PickupPointDetail>;
  approve(
    actor: AdminActor,
    pointId: string,
    evidence: string,
    requestId: string,
    ip: string,
    target: string,
  ): Promise<PickupPointSummary>;
  deactivate(
    actor: AdminActor,
    pointId: string,
    reason: string | undefined,
    requestId: string,
    ip: string,
    target: string,
  ): Promise<PickupPointSummary>;
  link(
    actor: AdminActor,
    pointId: string,
    sellerAccountId: string,
    evidenceNote: string,
    requestId: string,
    ip: string,
    target: string,
  ): Promise<PickupPointDetail>;
}

function encodeCursor(row: PickupPointRow): string {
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

function toSellerPickupPoint(row: PickupPointRow): SellerPickupPoint {
  return {
    id: row.id,
    name: row.name,
    address: row.address,
    status: row.status,
    createdAt: row.createdAt.toISOString(),
  };
}

function toPickupPointSummary(row: PickupPointRow): PickupPointSummary {
  return {
    id: row.id,
    name: row.name,
    address: row.address,
    status: row.status,
    proposedBySellerAccountId: row.proposedBySellerAccountId,
    permissionEvidence: row.permissionEvidence,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export class PickupPointService implements PickupPointServicePort {
  constructor(
    private readonly repository: PickupPointRepositoryPort,
    private readonly auditWriter: AuditWriterPort,
    private readonly membership: SellerAccountResolverPort,
  ) {}

  async listPublicPoints(): Promise<PickupPointPublicListResponse> {
    const points = await this.repository.listApprovedPoints();
    return {
      points: points.map((point) => ({ id: point.id, name: point.name, address: point.address })),
    };
  }

  async propose(userId: string, body: SellerPickupPointProposalBody): Promise<SellerPickupPoint> {
    const sellerAccountId = await this.resolveSellerAccountId(userId);
    const point = await this.repository.createProposal({
      sellerAccountId,
      name: body.name,
      address: body.address,
    });
    return toSellerPickupPoint(point);
  }

  async listOwn(userId: string): Promise<SellerPickupPointListResponse> {
    const sellerAccountId = await this.resolveSellerAccountId(userId);
    const points = await this.repository.listBySeller(sellerAccountId);
    return { points: points.map(toSellerPickupPoint) };
  }

  async adminList(query: PickupPointListQuery): Promise<PickupPointListResponse> {
    const after = query.cursor === undefined ? undefined : decodeCursor(query.cursor);
    if (query.cursor !== undefined && after === undefined) {
      throw new AppError('VALIDATION_FAILED', 'Invalid cursor');
    }
    const { points, hasMore } = await this.repository.listPoints({
      status: query.status,
      after,
      limit: query.limit,
    });
    const last = points[points.length - 1];
    return {
      points: points.map(toPickupPointSummary),
      nextCursor: hasMore && last !== undefined ? encodeCursor(last) : null,
    };
  }

  async adminGet(pointId: string): Promise<PickupPointDetail> {
    const point = await this.repository.getPoint(pointId);
    if (point === undefined) {
      throw new AppError('NOT_FOUND', 'Pickup point not found');
    }
    const linkedSellers = await this.repository.listLinkedSellers(pointId);
    return {
      ...toPickupPointSummary(point),
      linkedSellers: linkedSellers.map((link) => ({
        sellerAccountId: link.sellerAccountId,
        displayName: link.displayName,
        permissionConfirmedAt: link.permissionConfirmedAt.toISOString(),
        confirmedBy: link.confirmedBy,
        evidenceNote: link.evidenceNote,
      })),
    };
  }

  async approve(
    actor: AdminActor,
    pointId: string,
    evidence: string,
    requestId: string,
    ip: string,
    target: string,
  ): Promise<PickupPointSummary> {
    const point = await this.repository.getPoint(pointId);
    if (point === undefined) {
      throw new AppError('NOT_FOUND', 'Pickup point not found');
    }
    const from = point.status;
    const allowed = canTransitionPickupPoint(from, 'approved');

    await this.auditWriter.write({
      actorId: actor.userId,
      actorEmail: actor.email,
      role: actor.role,
      action: 'pickup_point_approved',
      target,
      entityType: 'pickup_point',
      entityId: pointId,
      before: { status: from },
      after: allowed ? { status: 'approved' } : null,
      requestId,
      ip,
      at: new Date(),
    });

    if (!allowed) {
      throw new AppError(
        'INVALID_PICKUP_POINT_STATUS_TRANSITION',
        `Cannot move a ${from} pickup point to approved`,
      );
    }

    const result = await this.repository.approvePoint({
      id: pointId,
      evidence,
      confirmedBy: actor.userId,
    });
    if (result === undefined) {
      // A-06: correct the optimistic entry with the state that actually won.
      const actual = await this.repository.getPoint(pointId);
      await this.auditWriter.write({
        actorId: actor.userId,
        actorEmail: actor.email,
        role: actor.role,
        action: 'pickup_point_approved',
        target,
        entityType: 'pickup_point',
        entityId: pointId,
        before: actual === undefined ? null : { status: actual.status },
        after: null,
        requestId,
        ip,
        at: new Date(),
      });
      throw new AppError(
        'INVALID_PICKUP_POINT_STATUS_TRANSITION',
        `Pickup point status changed concurrently; expected ${from}`,
      );
    }
    return toPickupPointSummary(result.point);
  }

  async deactivate(
    actor: AdminActor,
    pointId: string,
    reason: string | undefined,
    requestId: string,
    ip: string,
    target: string,
  ): Promise<PickupPointSummary> {
    const point = await this.repository.getPoint(pointId);
    if (point === undefined) {
      throw new AppError('NOT_FOUND', 'Pickup point not found');
    }
    const from = point.status;
    const allowed = canTransitionPickupPoint(from, 'inactive');

    await this.auditWriter.write({
      actorId: actor.userId,
      actorEmail: actor.email,
      role: actor.role,
      action: 'pickup_point_deactivated',
      target,
      entityType: 'pickup_point',
      entityId: pointId,
      before: { status: from },
      after: allowed ? { status: 'inactive', ...(reason === undefined ? {} : { reason }) } : null,
      requestId,
      ip,
      at: new Date(),
    });

    if (!allowed) {
      throw new AppError(
        'INVALID_PICKUP_POINT_STATUS_TRANSITION',
        `Cannot move a ${from} pickup point to inactive`,
      );
    }

    const updated = await this.repository.transitionStatus(pointId, from, 'inactive');
    if (updated === undefined) {
      // A-06: correct the optimistic entry with the state that actually won.
      const actual = await this.repository.getPoint(pointId);
      await this.auditWriter.write({
        actorId: actor.userId,
        actorEmail: actor.email,
        role: actor.role,
        action: 'pickup_point_deactivated',
        target,
        entityType: 'pickup_point',
        entityId: pointId,
        before: actual === undefined ? null : { status: actual.status },
        after: null,
        requestId,
        ip,
        at: new Date(),
      });
      throw new AppError(
        'INVALID_PICKUP_POINT_STATUS_TRANSITION',
        `Pickup point status changed concurrently; expected ${from}`,
      );
    }
    return toPickupPointSummary(updated);
  }

  async link(
    actor: AdminActor,
    pointId: string,
    sellerAccountId: string,
    evidenceNote: string,
    requestId: string,
    ip: string,
    target: string,
  ): Promise<PickupPointDetail> {
    const point = await this.repository.getPoint(pointId);
    if (point === undefined) {
      throw new AppError('NOT_FOUND', 'Pickup point not found');
    }
    // A-06: validate the link target before auditing so a missing seller
    // account never leaves a link attempt entry.
    if (!(await this.repository.sellerExists(sellerAccountId))) {
      throw new AppError('NOT_FOUND', 'Seller account not found');
    }
    const allowed = point.status === 'approved';

    await this.auditWriter.write({
      actorId: actor.userId,
      actorEmail: actor.email,
      role: actor.role,
      action: 'pickup_point_linked',
      target,
      entityType: 'pickup_point',
      entityId: pointId,
      before: null,
      after: allowed ? { sellerAccountId, evidenceNote } : null,
      requestId,
      ip,
      at: new Date(),
    });

    if (!allowed) {
      throw new AppError(
        'INVALID_PICKUP_POINT_STATUS_TRANSITION',
        `Only an approved pickup point can be linked; this point is ${point.status}`,
      );
    }

    const result = await this.repository.createLink({
      sellerAccountId,
      pickupPointId: pointId,
      confirmedBy: actor.userId,
      evidenceNote,
    });
    if (result.status === 'duplicate') {
      // A-06: correct the optimistic entry — the link already existed, so
      // record the refusal against the point's actual state.
      await this.auditWriter.write({
        actorId: actor.userId,
        actorEmail: actor.email,
        role: actor.role,
        action: 'pickup_point_linked',
        target,
        entityType: 'pickup_point',
        entityId: pointId,
        before: { status: point.status },
        after: null,
        requestId,
        ip,
        at: new Date(),
      });
      throw new AppError(
        'PICKUP_POINT_LINK_EXISTS',
        'Seller is already linked to this pickup point',
      );
    }
    return this.adminGet(pointId);
  }

  private async resolveSellerAccountId(userId: string): Promise<string> {
    const sellerAccountId = await this.membership.getSellerAccountIdByUser(userId);
    if (sellerAccountId === undefined) {
      throw new AppError('NOT_FOUND', 'Seller account not found');
    }
    return sellerAccountId;
  }
}
