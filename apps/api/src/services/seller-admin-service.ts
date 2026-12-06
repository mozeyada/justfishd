import type { Role, SellerStatus } from '@justfishd/domain';
import {
  DOCUMENT_SIGNED_URL_TTL_SECONDS,
  canTransitionSeller,
  isDocumentExpired,
} from '@justfishd/domain';
import {
  AppError,
  type SellerCancellationPolicyBody,
  type SellerDetail,
  type SellerListQuery,
  type SellerListResponse,
  type SellerSummary,
} from '@justfishd/contracts';

import type { AuditAction, AuditWriterPort } from '../ports/audit-writer.js';
import type { StorageProviderPort } from '../ports/storage-provider.js';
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
  getDocument(sellerAccountId: string, documentId: string): Promise<SellerDocumentRow | undefined>;
  transitionStatus(
    id: string,
    from: SellerStatus,
    to: SellerStatus,
    approvedBy: string | undefined,
  ): Promise<SellerAccountRow | undefined>;
  updateCancellationPolicy(
    id: string,
    expected: { cancelCutoffHours: number; cancelPenaltyCents: bigint },
    next: { cancelCutoffHours: number; cancelPenaltyCents: bigint },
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
  getDocumentViewUrl(
    actor: AdminActor,
    sellerId: string,
    documentId: string,
    requestId: string,
    ip: string,
    target: string,
  ): Promise<string>;
  updateCancellationPolicy(
    actor: AdminActor,
    sellerId: string,
    body: SellerCancellationPolicyBody,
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
    private readonly storage: StorageProviderPort,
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

  // Founder document review (audit Medium 2b): every view of a seller's
  // identity evidence is audited (the D-08 compensating control) and the
  // signed URL lives five minutes, so a leaked link expires quickly.
  async getDocumentViewUrl(
    actor: AdminActor,
    sellerId: string,
    documentId: string,
    requestId: string,
    ip: string,
    target: string,
  ): Promise<string> {
    const document = await this.repository.getDocument(sellerId, documentId);
    if (document === undefined) {
      throw new AppError('NOT_FOUND', 'Seller document not found');
    }

    await this.auditWriter.write({
      actorId: actor.userId,
      actorEmail: actor.email,
      role: actor.role,
      action: 'seller_document_viewed',
      target,
      entityType: 'seller_document',
      entityId: documentId,
      before: { sellerAccountId: sellerId, kind: document.kind, storageKey: document.storageKey },
      after: { sellerAccountId: sellerId, kind: document.kind, storageKey: document.storageKey },
      requestId,
      ip,
      at: new Date(),
    });

    return this.storage.signedGetUrl(document.storageKey, DOCUMENT_SIGNED_URL_TTL_SECONDS);
  }

  // Founder-only D-LC policy override (F-1), same fail-closed A-06 audit
  // pattern as the status transitions.
  async updateCancellationPolicy(
    actor: AdminActor,
    sellerId: string,
    body: SellerCancellationPolicyBody,
    requestId: string,
    ip: string,
    target: string,
  ): Promise<SellerSummary> {
    const seller = await this.repository.getSeller(sellerId);
    if (seller === undefined) {
      throw new AppError('NOT_FOUND', 'Seller not found');
    }
    const before = {
      cancelCutoffHours: seller.cancelCutoffHours,
      cancelPenaltyCents: Number(seller.cancelPenaltyCents),
    };
    const after = {
      cancelCutoffHours: body.cancelCutoffHours,
      cancelPenaltyCents: body.cancelPenaltyCents,
    };

    await this.writePolicyAudit(actor, sellerId, requestId, ip, target, before, after);

    const updated = await this.repository.updateCancellationPolicy(
      sellerId,
      { ...before, cancelPenaltyCents: BigInt(before.cancelPenaltyCents) },
      { ...after, cancelPenaltyCents: BigInt(after.cancelPenaltyCents) },
    );
    if (updated === undefined) {
      // A-06: correct the optimistic entry with the policy that actually won.
      const actual = await this.repository.getSeller(sellerId);
      await this.writePolicyAudit(
        actor,
        sellerId,
        requestId,
        ip,
        target,
        actual === undefined
          ? null
          : {
              cancelCutoffHours: actual.cancelCutoffHours,
              cancelPenaltyCents: Number(actual.cancelPenaltyCents),
            },
        null,
      );
      throw new AppError(
        'SELLER_POLICY_CONFLICT',
        'Cancellation policy changed concurrently; review the current policy and retry',
      );
    }
    return toSellerSummary(updated);
  }

  private async writePolicyAudit(
    actor: AdminActor,
    sellerId: string,
    requestId: string,
    ip: string,
    target: string,
    before: unknown,
    after: unknown,
  ): Promise<void> {
    await this.auditWriter.write({
      actorId: actor.userId,
      actorEmail: actor.email,
      role: actor.role,
      action: 'seller_cancellation_policy_updated',
      target,
      entityType: 'seller_account',
      entityId: sellerId,
      before,
      after,
      requestId,
      ip,
      at: new Date(),
    });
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
      // A-06: correct the optimistic entry with the state that actually won.
      const actual = await this.repository.getSeller(sellerId);
      await this.auditWriter.write({
        actorId: actor.userId,
        actorEmail: actor.email,
        role: actor.role,
        action: ACTIONS[kind],
        target,
        entityType: 'seller_account',
        entityId: sellerId,
        before: actual === undefined ? null : { status: actual.status },
        after: null,
        requestId,
        ip,
        at: new Date(),
      });
      throw new AppError(
        'INVALID_SELLER_STATUS_TRANSITION',
        `Seller status changed concurrently; expected ${from}`,
      );
    }
    return toSellerSummary(updated);
  }
}
