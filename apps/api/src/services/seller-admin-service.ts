import type { Role, SellerStatus } from '@justfishd/domain';
import { canTransitionSeller, isDocumentExpired } from '@justfishd/domain';
import {
  AppError,
  type SellerDetail,
  type SellerListQuery,
  type SellerListResponse,
  type SellerSummary,
} from '@justfishd/contracts';

import type { AuditAction, AuditWriterPort } from '../ports/audit-writer.js';
import type {
  SellerAccountRow,
  SellerDocumentRow,
} from '../repositories/seller-admin-repository.js';

export interface AdminActor {
  userId: string;
  email: string;
  role: Role;
}

export interface SellerAdminRepositoryPort {
  listSellers(options: {
    status: SellerStatus | undefined;
    after: { createdAt: Date; id: string } | undefined;
    limit: number;
  }): Promise<{ sellers: SellerAccountRow[]; hasMore: boolean }>;
  getSeller(id: string): Promise<SellerAccountRow | undefined>;
  listDocuments(sellerAccountId: string): Promise<SellerDocumentRow[]>;
  transitionStatus(
    id: string,
    from: SellerStatus,
    to: SellerStatus,
    approvedBy: string | undefined,
  ): Promise<SellerAccountRow | undefined>;
}

export interface SellerAdminServicePort {
  listSellers(query: SellerListQuery): Promise<SellerListResponse>;
  getSeller(sellerId: string): Promise<SellerDetail>;
  approve(
    actor: AdminActor,
    sellerId: string,
    requestId: string,
    ip: string,
    target: string,
  ): Promise<SellerSummary>;
  reject(
    actor: AdminActor,
    sellerId: string,
    reason: string,
    requestId: string,
    ip: string,
    target: string,
  ): Promise<SellerSummary>;
  pause(
    actor: AdminActor,
    sellerId: string,
    reason: string | undefined,
    requestId: string,
    ip: string,
    target: string,
  ): Promise<SellerSummary>;
  resume(
    actor: AdminActor,
    sellerId: string,
    requestId: string,
    ip: string,
    target: string,
  ): Promise<SellerSummary>;
}

const ACTIONS: Record<TransitionKind, AuditAction> = {
  approve: 'seller_approved',
  reject: 'seller_rejected',
  pause: 'seller_paused',
  resume: 'seller_resumed',
};

const TARGET_STATUS: Record<TransitionKind, SellerStatus> = {
  approve: 'approved',
  reject: 'rejected',
  pause: 'paused',
  resume: 'approved',
};

type TransitionKind = 'approve' | 'reject' | 'pause' | 'resume';

function encodeCursor(row: SellerAccountRow): string {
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

function toSellerSummary(row: SellerAccountRow): SellerSummary {
  return {
    id: row.id,
    abn: row.abn,
    legalName: row.legalName,
    tradingName: row.tradingName,
    displayName: row.displayName,
    boatName: row.boatName,
    port: row.port,
    primaryMethod: row.primaryMethod,
    status: row.status,
    cancelCutoffHours: row.cancelCutoffHours,
    cancelPenaltyCents: Number(row.cancelPenaltyCents),
    createdAt: row.createdAt.toISOString(),
  };
}

export class SellerAdminService implements SellerAdminServicePort {
  constructor(
    private readonly repository: SellerAdminRepositoryPort,
    private readonly auditWriter: AuditWriterPort,
  ) {}

  async listSellers(query: SellerListQuery): Promise<SellerListResponse> {
    const after = query.cursor === undefined ? undefined : decodeCursor(query.cursor);
    if (query.cursor !== undefined && after === undefined) {
      throw new AppError('VALIDATION_FAILED', 'Invalid cursor');
    }
    const { sellers, hasMore } = await this.repository.listSellers({
      status: query.status,
      after,
      limit: query.limit,
    });
    const last = sellers[sellers.length - 1];
    return {
      sellers: sellers.map(toSellerSummary),
      nextCursor: hasMore && last !== undefined ? encodeCursor(last) : null,
    };
  }

  async getSeller(sellerId: string): Promise<SellerDetail> {
    const seller = await this.repository.getSeller(sellerId);
    if (seller === undefined) {
      throw new AppError('NOT_FOUND', 'Seller not found');
    }
    const documents = await this.repository.listDocuments(sellerId);
    const now = new Date();
    return {
      ...toSellerSummary(seller),
      bio: seller.bio,
      stripeAccountId: seller.stripeAccountId,
      payoutEnabled: seller.payoutEnabled,
      approvedAt: seller.approvedAt === null ? null : seller.approvedAt.toISOString(),
      approvedBy: seller.approvedBy,
      documents: documents.map((document) => ({
        id: document.id,
        kind: document.kind,
        mime: document.mime,
        validUntil: document.validUntil.toISOString(),
        expired: isDocumentExpired(document.validUntil, now),
      })),
    };
  }

  async approve(
    actor: AdminActor,
    sellerId: string,
    requestId: string,
    ip: string,
    target: string,
  ): Promise<SellerSummary> {
    return this.transition(actor, 'approve', sellerId, undefined, requestId, ip, target);
  }

  async reject(
    actor: AdminActor,
    sellerId: string,
    reason: string,
    requestId: string,
    ip: string,
    target: string,
  ): Promise<SellerSummary> {
    return this.transition(actor, 'reject', sellerId, { reason }, requestId, ip, target);
  }

  async pause(
    actor: AdminActor,
    sellerId: string,
    reason: string | undefined,
    requestId: string,
    ip: string,
    target: string,
  ): Promise<SellerSummary> {
    return this.transition(
      actor,
      'pause',
      sellerId,
      reason === undefined ? {} : { reason },
      requestId,
      ip,
      target,
    );
  }

  async resume(
    actor: AdminActor,
    sellerId: string,
    requestId: string,
    ip: string,
    target: string,
  ): Promise<SellerSummary> {
    return this.transition(actor, 'resume', sellerId, undefined, requestId, ip, target);
  }

  // The audit entry records the intended transition and is written BEFORE the
  // conditional update: an audit-write failure aborts with no state change
  // (fail-closed), and a lost concurrent update still leaves an audited
  // attempt that the founder sees as a 400.
  private async transition(
    actor: AdminActor,
    kind: TransitionKind,
    sellerId: string,
    notes: Record<string, string> | undefined,
    requestId: string,
    ip: string,
    target: string,
  ): Promise<SellerSummary> {
    const seller = await this.repository.getSeller(sellerId);
    if (seller === undefined) {
      throw new AppError('NOT_FOUND', 'Seller not found');
    }
    const from = seller.status;
    const to = TARGET_STATUS[kind];
    const allowed = canTransitionSeller(from, to);

    await this.auditWriter.write({
      actorId: actor.userId,
      actorEmail: actor.email,
      role: actor.role,
      action: ACTIONS[kind],
      target,
      entityType: 'seller_account',
      entityId: sellerId,
      before: { status: from },
      after: allowed ? { status: to, ...notes } : null,
      requestId,
      ip,
      at: new Date(),
    });

    if (!allowed) {
      throw new AppError(
        'INVALID_SELLER_STATUS_TRANSITION',
        `Cannot move a ${from} seller to ${to}`,
      );
    }

    const updated = await this.repository.transitionStatus(
      sellerId,
      from,
      to,
      to === 'approved' ? actor.userId : undefined,
    );
    if (updated === undefined) {
      throw new AppError(
        'INVALID_SELLER_STATUS_TRANSITION',
        `Seller status changed concurrently; expected ${from}`,
      );
    }
    return toSellerSummary(updated);
  }
}
