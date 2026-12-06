import { checkOrderQuantity, commissionCents, itemTotalCents } from '@justfishd/domain';
import type { Role } from '@justfishd/domain';
import {
  AppError,
  type CreateOrderBody,
  type OrderDto,
  type OrderListQuery,
  type OrderListResponse,
} from '@justfishd/contracts';
import { randomUUID } from 'node:crypto';

import type { AuditWriterPort } from '../ports/audit-writer.js';
import type { JobQueuePort } from '../ports/job-queue.js';
import type {
  OrderDisplayRow,
  OrderRepositoryPort,
  OrderRow,
} from '../repositories/order-repository.js';

export interface OrderActor {
  userId: string;
  email: string;
  role: Role;
}

export interface OrderServicePort {
  create(
    actor: OrderActor,
    idempotencyKey: string,
    body: CreateOrderBody,
    requestId: string,
    ip: string,
    target: string,
  ): Promise<OrderDto>;
  list(actor: OrderActor, query: OrderListQuery): Promise<OrderListResponse>;
  get(actor: OrderActor, orderId: string): Promise<OrderDto>;
}

function encodeCursor(order: OrderRow): string {
  return `${order.createdAt.toISOString()}|${order.id}`;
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

function toDto(display: OrderDisplayRow): OrderDto {
  const order = display.order;
  return {
    id: order.id,
    status: order.status,
    listingId: order.listingId,
    grams: order.grams,
    itemTotalCents: Number(order.itemTotalCents),
    deliveryFeeCents: Number(order.deliveryFeeCents),
    totalCents: Number(order.totalCents),
    reservationExpiresAt: order.reservationExpiresAt.toISOString(),
    speciesName: display.displaySpeciesName,
    sellerDisplayName: display.displaySellerName,
    pickupPointName: display.displayPickupPointName,
    pickupPointAddress: display.displayPickupPointAddress,
    pickupWindowStart: display.pickupWindowStart.toISOString(),
    pickupWindowEnd: display.pickupWindowEnd.toISOString(),
    createdAt: order.createdAt.toISOString(),
  };
}

// Order creation (T1, §2.7): the service validates and computes everything;
// the repository does the atomic conditional reservation. A same-key replay
// returns the existing order without touching stock; a same-key request with
// different details is a typed 409. Creation follows the A-06 fail-closed
// audit pattern: the attempt entry is written before the conditional write,
// and a lost race is corrected with a null-after entry.
export class OrderService implements OrderServicePort {
  constructor(
    private readonly repository: OrderRepositoryPort,
    private readonly auditWriter: AuditWriterPort,
    private readonly jobQueue: JobQueuePort,
  ) {}

  async create(
    actor: OrderActor,
    idempotencyKey: string,
    body: CreateOrderBody,
    requestId: string,
    ip: string,
    target: string,
  ): Promise<OrderDto> {
    const replay = await this.repository.findByIdempotency(actor.userId, idempotencyKey);
    if (replay !== undefined) {
      if (replay.listingId !== body.listingId || replay.grams !== body.grams) {
        throw new AppError(
          'ORDER_EXISTS',
          'An order with this idempotency key already exists with different details',
        );
      }
      return toDto(await this.requireDisplay(replay.id, actor.userId));
    }

    const settings = await this.repository.getActivePlatformSettings();
    if (settings === undefined) {
      throw new AppError('INTERNAL', 'Platform settings unavailable');
    }
    if (settings.killSwitch) {
      throw new AppError('ORDERING_PAUSED', 'Ordering is temporarily paused');
    }

    const listing = await this.repository.getOrderableListing(body.listingId);
    if (listing === undefined) {
      throw new AppError('NOT_FOUND', 'Listing not found');
    }
    const quantity = checkOrderQuantity(body.grams, listing.minGrams);
    if (!quantity.ok) {
      throw new AppError('INVALID_QUANTITY', quantity.reason ?? 'Invalid quantity');
    }
    const now = new Date();
    if (
      listing.status !== 'published' ||
      listing.sellerStatus !== 'approved' ||
      listing.pickupWindowEnd.getTime() <= now.getTime()
    ) {
      throw new AppError('LISTING_UNAVAILABLE', 'Listing is not available');
    }
    if (listing.availableGrams < body.grams) {
      throw new AppError('SOLD_OUT', 'Not enough stock remaining');
    }

    const itemTotal = itemTotalCents(listing.pricePerKgCents, body.grams);
    const commission = commissionCents(itemTotal, settings.commissionBps);
    const deliveryFee = settings.buyerFeeCents;
    const total = itemTotal + deliveryFee;
    const reservationExpiresAt = new Date(now.getTime() + settings.reservationMinutes * 60_000);

    const snapshot = {
      listingId: listing.listingId,
      grams: body.grams,
      itemTotalCents: Number(itemTotal),
      commissionCents: Number(commission),
      totalCents: Number(total),
      deliveryFeeCents: Number(deliveryFee),
      reservationExpiresAt: reservationExpiresAt.toISOString(),
    };
    await this.auditWriter.write({
      actorId: actor.userId,
      actorEmail: actor.email,
      role: actor.role,
      action: 'order_created',
      target,
      entityType: 'order',
      entityId: null,
      before: null,
      after: snapshot,
      requestId,
      ip,
      at: now,
    });

    // The order id is generated here so the expiry job can be scheduled
    // before the insert: if scheduling fails, no order is created (fail
    // closed); if the insert loses a race, the delayed job no-ops on the
    // missing order. The every-minute sweep stays as the safety net.
    const orderId = randomUUID();
    await this.jobQueue.scheduleExpireReservation(orderId, reservationExpiresAt);

    const result = await this.repository.create({
      orderId,
      actor: { authSubject: actor.userId, email: actor.email },
      idempotencyKey,
      listingId: listing.listingId,
      sellerAccountId: listing.sellerAccountId,
      grams: body.grams,
      itemTotalCents: itemTotal,
      commissionCents: commission,
      totalCents: total,
      deliveryFeeCents: deliveryFee,
      cancelCutoffHours: listing.cancelCutoffHours,
      cancelPenaltyCents: listing.cancelPenaltyCents,
      reservationExpiresAt,
      now,
    });

    if (result.status === 'created') {
      return toDto(await this.requireDisplay(result.row.id, actor.userId));
    }

    await this.correctCreationAudit(actor, target, requestId, ip);

    if (result.status === 'order_exists') {
      if (result.row.listingId !== body.listingId || result.row.grams !== body.grams) {
        throw new AppError(
          'ORDER_EXISTS',
          'An order with this idempotency key already exists with different details',
        );
      }
      return toDto(await this.requireDisplay(result.row.id, actor.userId));
    }

    // The conditional reservation lost: decide between the two typed races.
    const current = await this.repository.getOrderableListing(body.listingId);
    if (
      current === undefined ||
      current.status !== 'published' ||
      current.sellerStatus !== 'approved' ||
      current.pickupWindowEnd.getTime() <= now.getTime()
    ) {
      throw new AppError('LISTING_UNAVAILABLE', 'Listing is no longer available');
    }
    throw new AppError('SOLD_OUT', 'Not enough stock remaining');
  }

  async list(actor: OrderActor, query: OrderListQuery): Promise<OrderListResponse> {
    const after = query.cursor === undefined ? undefined : decodeCursor(query.cursor);
    if (query.cursor !== undefined && after === undefined) {
      throw new AppError('VALIDATION_FAILED', 'Invalid cursor');
    }
    const { orders, hasMore } = await this.repository.listForBuyer(actor.userId, {
      after,
      limit: query.limit,
    });
    const last = orders[orders.length - 1];
    return {
      orders: orders.map(toDto),
      nextCursor: hasMore && last !== undefined ? encodeCursor(last.order) : null,
    };
  }

  async get(actor: OrderActor, orderId: string): Promise<OrderDto> {
    const display = await this.repository.getOrderForBuyer(orderId, actor.userId);
    if (display === undefined) {
      throw new AppError('NOT_FOUND', 'Order not found');
    }
    return toDto(display);
  }

  private async requireDisplay(orderId: string, userId: string): Promise<OrderDisplayRow> {
    const display = await this.repository.getOrderForBuyer(orderId, userId);
    if (display === undefined) {
      throw new AppError('INTERNAL', 'Order created but not found');
    }
    return display;
  }

  private async correctCreationAudit(
    actor: OrderActor,
    target: string,
    requestId: string,
    ip: string,
  ): Promise<void> {
    await this.auditWriter.write({
      actorId: actor.userId,
      actorEmail: actor.email,
      role: actor.role,
      action: 'order_created',
      target,
      entityType: 'order',
      entityId: null,
      before: null,
      after: null,
      requestId,
      ip,
      at: new Date(),
    });
  }
}
