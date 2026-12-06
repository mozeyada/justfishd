import { canTransitionOrder } from '@justfishd/domain';
import type { OrderEventKind, OrderStatus, Role } from '@justfishd/domain';
import { AppError } from '@justfishd/contracts';

import type { AuditWriterPort } from '../ports/audit-writer.js';
import type { OrderRepositoryPort } from '../repositories/order-repository.js';

export interface OrderTransitionActorInput {
  id: string;
  email: string;
  role: Role;
}

export interface OrderTransitionRequest {
  orderId: string;
  from: OrderStatus;
  to: OrderStatus;
  kind: OrderEventKind;
  // Optional: system transitions (expiry job, verified provider events)
  // record the event with a null actor, mirroring §5.1 order_events.
  actor?: OrderTransitionActorInput;
  reason?: string;
  penaltyCents?: bigint;
  pickupPointId?: string;
  occurredAt?: Date;
}

export interface OrderTransitionOutcome {
  orderId: string;
  from: OrderStatus;
  to: OrderStatus;
  occurredAt: string;
}

export interface OrderTransitionServicePort {
  transition(
    request: OrderTransitionRequest,
    requestId: string,
    ip: string,
    target: string,
  ): Promise<OrderTransitionOutcome>;
}

// Generic transition entry point (T2-T16). Callers resolve order existence,
// ownership and the observed `from` status; the domain map rejects forbidden
// pairs and the repository's conditional UPDATE turns a stale `from` into a
// typed conflict. Buyer and seller actions are recorded by the repository in
// order_events; founder actions are additionally written to the append-only
// audit_log with the A-06 fail-closed pattern (attempt entry first, null-after
// correction on a lost race). System transitions (no actor) leave the
// order_events actor columns null.
export class OrderTransitionService implements OrderTransitionServicePort {
  constructor(
    private readonly repository: OrderRepositoryPort,
    private readonly auditWriter: AuditWriterPort,
  ) {}

  async transition(
    request: OrderTransitionRequest,
    requestId: string,
    ip: string,
    target: string,
  ): Promise<OrderTransitionOutcome> {
    const allowed = canTransitionOrder(request.from, request.to);

    if (request.actor?.role === 'founder') {
      await this.writeAudit(request.actor, request, allowed, requestId, ip, target);
    }

    if (!allowed) {
      throw new AppError(
        'INVALID_ORDER_STATUS_TRANSITION',
        `Cannot move an order from ${request.from} to ${request.to}`,
      );
    }

    const result = await this.repository.transitionOrderStatus({
      orderId: request.orderId,
      from: request.from,
      to: request.to,
      kind: request.kind,
      actor: request.actor,
      reason: request.reason,
      penaltyCents: request.penaltyCents,
      pickupPointId: request.pickupPointId,
      occurredAt: request.occurredAt,
      now: new Date(),
    });

    if (result.status === 'conflict') {
      if (request.actor?.role === 'founder') {
        await this.writeCorrectiveAudit(request.actor, request, requestId, ip, target);
      }
      throw new AppError(
        'INVALID_ORDER_STATUS_TRANSITION',
        `Order status changed concurrently; expected ${request.from}`,
      );
    }

    return {
      orderId: result.order.id,
      from: request.from,
      to: request.to,
      occurredAt: result.event.occurredAt.toISOString(),
    };
  }

  private async writeAudit(
    actor: OrderTransitionActorInput,
    request: OrderTransitionRequest,
    allowed: boolean,
    requestId: string,
    ip: string,
    target: string,
  ): Promise<void> {
    await this.auditWriter.write({
      actorId: actor.id,
      actorEmail: actor.email,
      role: actor.role,
      action: 'order_status_changed',
      target,
      entityType: 'order',
      entityId: request.orderId,
      before: { status: request.from },
      after: allowed ? this.snapshot(request) : null,
      requestId,
      ip,
      at: new Date(),
    });
  }

  private async writeCorrectiveAudit(
    actor: OrderTransitionActorInput,
    request: OrderTransitionRequest,
    requestId: string,
    ip: string,
    target: string,
  ): Promise<void> {
    await this.auditWriter.write({
      actorId: actor.id,
      actorEmail: actor.email,
      role: actor.role,
      action: 'order_status_changed',
      target,
      entityType: 'order',
      entityId: request.orderId,
      before: null,
      after: null,
      requestId,
      ip,
      at: new Date(),
    });
  }

  private snapshot(request: OrderTransitionRequest): Record<string, unknown> {
    return {
      status: request.to,
      kind: request.kind,
      reason: request.reason ?? null,
      penaltyCents: request.penaltyCents === undefined ? null : Number(request.penaltyCents),
    };
  }
}
