import { canTransitionSeller } from '@justfishd/domain';
import type { Role } from '@justfishd/domain';
import { AppError, type SellerApplication, type SellerApplicationBody } from '@justfishd/contracts';

import type { AuditAction, AuditWriterPort } from '../ports/audit-writer.js';
import type {
  SellerApplicationRepositoryPort,
  SellerApplicationRow,
} from '../repositories/seller-application-repository.js';

export interface SellerApplicationActor {
  userId: string;
  email: string;
  role: Role;
}

export interface SellerApplicationResolverPort {
  getSellerAccountIdByUserAnyStatus(userId: string): Promise<string | undefined>;
}

export interface SellerApplicationServicePort {
  create(
    actor: SellerApplicationActor,
    body: SellerApplicationBody,
    requestId: string,
    ip: string,
    target: string,
  ): Promise<SellerApplication>;
  get(actor: SellerApplicationActor): Promise<SellerApplication>;
  update(
    actor: SellerApplicationActor,
    body: SellerApplicationBody,
    requestId: string,
    ip: string,
    target: string,
  ): Promise<SellerApplication>;
  submit(
    actor: SellerApplicationActor,
    requestId: string,
    ip: string,
    target: string,
  ): Promise<SellerApplication>;
}

function toApplication(row: SellerApplicationRow): SellerApplication {
  return {
    displayName: row.displayName,
    tradingName: row.tradingName,
    boatName: row.boatName,
    port: row.port,
    primaryMethod: row.primaryMethod,
    bio: row.bio,
    cancelCutoffHours: row.cancelCutoffHours,
    cancelPenaltyCents: Number(row.cancelPenaltyCents),
    abn: row.abn,
    legalName: row.legalName,
    status: row.status,
  };
}

function snapshot(row: SellerApplicationRow): Record<string, unknown> {
  return {
    abn: row.abn,
    legalName: row.legalName,
    displayName: row.displayName,
    tradingName: row.tradingName,
    boatName: row.boatName,
    port: row.port,
    primaryMethod: row.primaryMethod,
    bio: row.bio,
    status: row.status,
  };
}

// Seller sign-up (A-08): a signed-in buyer creates a draft application,
// edits it until ready, and submits it for founder review. The A-06
// fail-closed pattern holds throughout: the attempt entry is written before
// the conditional write, and a lost concurrent update is corrected with a
// second entry whose `after` is null and surfaces as a typed error.
export class SellerApplicationService implements SellerApplicationServicePort {
  constructor(
    private readonly repository: SellerApplicationRepositoryPort,
    private readonly resolver: SellerApplicationResolverPort,
    private readonly auditWriter: AuditWriterPort,
  ) {}

  async create(
    actor: SellerApplicationActor,
    body: SellerApplicationBody,
    requestId: string,
    ip: string,
    target: string,
  ): Promise<SellerApplication> {
    const existing = await this.resolver.getSellerAccountIdByUserAnyStatus(actor.userId);
    if (existing !== undefined) {
      throw new AppError('SELLER_ACCOUNT_EXISTS', 'This user already has a seller account');
    }

    await this.auditWriter.write({
      actorId: actor.userId,
      actorEmail: actor.email,
      role: actor.role,
      action: 'seller_application_created',
      target,
      entityType: 'seller_account',
      entityId: null,
      before: null,
      after: { ...body },
      requestId,
      ip,
      at: new Date(),
    });

    const result = await this.repository.createApplication({
      actor: { userId: actor.userId, email: actor.email },
      application: {
        abn: body.abn,
        legalName: body.legalName,
        displayName: body.displayName,
        tradingName: body.tradingName,
        boatName: body.boatName,
        port: body.port,
        primaryMethod: body.primaryMethod,
        bio: body.bio,
      },
    });
    if (result.status === 'abn_taken') {
      await this.auditWriter.write({
        actorId: actor.userId,
        actorEmail: actor.email,
        role: actor.role,
        action: 'seller_application_created',
        target,
        entityType: 'seller_account',
        entityId: null,
        before: null,
        after: null,
        requestId,
        ip,
        at: new Date(),
      });
      throw new AppError('SELLER_ABN_TAKEN', 'This ABN is already registered');
    }
    return toApplication(result.row);
  }

  async get(actor: SellerApplicationActor): Promise<SellerApplication> {
    const row = await this.repository.getOwnByUser(actor.userId);
    if (row === undefined) {
      throw new AppError('NOT_FOUND', 'Seller application not found');
    }
    return toApplication(row);
  }

  async update(
    actor: SellerApplicationActor,
    body: SellerApplicationBody,
    requestId: string,
    ip: string,
    target: string,
  ): Promise<SellerApplication> {
    const current = await this.repository.getOwnByUser(actor.userId);
    if (current === undefined) {
      throw new AppError('NOT_FOUND', 'Seller application not found');
    }
    if (current.status !== 'draft' && current.status !== 'rejected') {
      throw new AppError(
        'SELLER_APPLICATION_LOCKED',
        `A ${current.status} application cannot be edited`,
      );
    }

    await this.writeEntry(actor, 'seller_application_updated', target, requestId, ip, {
      before: snapshot(current),
      after: { ...body },
      entityId: current.id,
    });

    const result = await this.repository.updateApplication(current.id, current.status, {
      abn: body.abn,
      legalName: body.legalName,
      displayName: body.displayName,
      tradingName: body.tradingName,
      boatName: body.boatName,
      port: body.port,
      primaryMethod: body.primaryMethod,
      bio: body.bio,
    });
    if (result.status === 'updated') {
      return toApplication(result.row);
    }

    const actual = await this.repository.getOwnByUser(actor.userId);
    await this.writeEntry(actor, 'seller_application_updated', target, requestId, ip, {
      before: actual === undefined ? null : snapshot(actual),
      after: null,
      entityId: current.id,
    });
    if (result.status === 'abn_taken') {
      throw new AppError('SELLER_ABN_TAKEN', 'This ABN is already registered');
    }
    throw new AppError(
      'INVALID_SELLER_STATUS_TRANSITION',
      `Seller application changed concurrently; expected ${current.status}`,
    );
  }

  async submit(
    actor: SellerApplicationActor,
    requestId: string,
    ip: string,
    target: string,
  ): Promise<SellerApplication> {
    const current = await this.repository.getOwnByUser(actor.userId);
    if (current === undefined) {
      throw new AppError('NOT_FOUND', 'Seller application not found');
    }
    const from = current.status;
    const allowed = canTransitionSeller(from, 'pending');

    await this.writeEntry(actor, 'seller_application_submitted', target, requestId, ip, {
      before: { status: from },
      after: allowed ? { status: 'pending' } : null,
      entityId: current.id,
    });

    if (!allowed) {
      throw new AppError(
        'INVALID_SELLER_STATUS_TRANSITION',
        `Cannot move a ${from} seller to pending`,
      );
    }

    const result = await this.repository.submitApplication(current.id, from);
    if (result.status === 'submitted') {
      return toApplication(result.row);
    }

    const actual = await this.repository.getOwnByUser(actor.userId);
    await this.writeEntry(actor, 'seller_application_submitted', target, requestId, ip, {
      before: actual === undefined ? null : { status: actual.status },
      after: null,
      entityId: current.id,
    });
    throw new AppError(
      'INVALID_SELLER_STATUS_TRANSITION',
      `Seller application changed concurrently; expected ${from}`,
    );
  }

  private async writeEntry(
    actor: SellerApplicationActor,
    action: AuditAction,
    target: string,
    requestId: string,
    ip: string,
    entry: {
      before: unknown;
      after: unknown;
      entityId: string | null;
    },
  ): Promise<void> {
    await this.auditWriter.write({
      actorId: actor.userId,
      actorEmail: actor.email,
      role: actor.role,
      action,
      target,
      entityType: 'seller_account',
      entityId: entry.entityId,
      before: entry.before,
      after: entry.after,
      requestId,
      ip,
      at: new Date(),
    });
  }
}
