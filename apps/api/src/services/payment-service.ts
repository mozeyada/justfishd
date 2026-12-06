import { AppError } from '@justfishd/contracts';
import type { CheckoutResponse, PayOrderBody } from '@justfishd/contracts';
import { PAYMENT_CURRENCY } from '@justfishd/domain';
import type { Role } from '@justfishd/domain';

import type { NormalizedPaymentEvent } from '../ports/payment-provider.js';
import type { PaymentProviderPort } from '../ports/payment-provider.js';
import type { OrderRepositoryPort } from '../repositories/order-repository.js';
import type { PaymentsRepositoryPort } from '../repositories/payments-repository.js';

export interface PaymentActor {
  // Auth subject (Clerk user id), pinned by the caller's session.
  userId: string;
  email: string;
  role: Role;
}

export type PaymentEventResult =
  | { status: 'paid' }
  | { status: 'refunded' }
  | { status: 'payment_failed' }
  | { status: 'quarantined' }
  | { status: 'already_processed' }
  | { status: 'ignored' };

export interface PaymentServicePort {
  checkout(actor: PaymentActor, orderId: string, idempotencyKey: string): Promise<CheckoutResponse>;
  pay(actor: PaymentActor, orderId: string, outcome: PayOrderBody['outcome']): Promise<void>;
  handleEvent(event: NormalizedPaymentEvent): Promise<PaymentEventResult>;
}

// T2/T3a payment processing (§2.7): only normalized provider events — never
// browser input — settle payments and move orders. The order transition is
// attempted first and the payment row marked second, so a crash in between
// is healed by event redelivery: a paid order with a still-pending payment
// replays into the 'paid' conflict branch and marks the payment succeeded.
// Mismatched events park the payment as requires_review and leave the order
// untouched (it expires normally); the founder review queue ships in TC.7.
export class PaymentService implements PaymentServicePort {
  constructor(
    private readonly orders: OrderRepositoryPort,
    private readonly payments: PaymentsRepositoryPort,
    private readonly provider: PaymentProviderPort,
  ) {}

  async checkout(
    actor: PaymentActor,
    orderId: string,
    idempotencyKey: string,
  ): Promise<CheckoutResponse> {
    const display = await this.orders.getOrderForBuyer(orderId, actor.userId);
    if (display === undefined) {
      throw new AppError('NOT_FOUND', 'Order not found');
    }
    if (display.order.status !== 'payment_pending') {
      throw new AppError('ORDER_NOT_PAYABLE', 'Order is not awaiting payment');
    }

    const { providerIntentId } = await this.provider.createPaymentIntent({
      orderId,
      amountCents: display.order.totalCents,
      currency: PAYMENT_CURRENCY,
      method: null,
      // Provider-level idempotency: the same checkout key replays the same
      // intent; a retry after a failed payment needs a fresh key.
      idempotencyKey: `checkout:${orderId}:${idempotencyKey}`,
    });
    const payment = await this.payments.findByProviderIntent(providerIntentId);
    if (payment === undefined) {
      throw new AppError('INTERNAL', 'Payment intent created but not found');
    }
    return {
      orderId,
      providerIntentId,
      amountCents: Number(payment.amountCents),
      currency: payment.currency,
      method: payment.method,
      status: payment.status,
    };
  }

  async pay(actor: PaymentActor, orderId: string, outcome: PayOrderBody['outcome']): Promise<void> {
    const display = await this.orders.getOrderForBuyer(orderId, actor.userId);
    if (display === undefined) {
      throw new AppError('NOT_FOUND', 'Order not found');
    }
    const pending = await this.payments.findPendingForOrder(orderId);
    if (pending === undefined) {
      throw new AppError('PAYMENT_NOT_FOUND', 'No payable payment intent for this order');
    }
    // Simulating settles through the registered event listener synchronously,
    // so any processing failure surfaces here (fail-closed: never claim
    // success when the platform side could not record it).
    const result = await this.provider.simulatePayment(pending.providerIntentId, outcome);
    if (result.status === 'not_pending') {
      throw new AppError('ORDER_NOT_PAYABLE', 'Payment intent is no longer payable');
    }
  }

  async handleEvent(event: NormalizedPaymentEvent): Promise<PaymentEventResult> {
    const payment = await this.payments.findByProviderIntent(event.providerIntentId);
    if (payment === undefined) {
      return { status: 'ignored' };
    }
    if (payment.status !== 'pending') {
      return { status: 'already_processed' };
    }

    if (event.type === 'payment_intent.failed') {
      const marked = await this.payments.markFailed(
        payment.providerIntentId,
        event.failureCode ?? 'payment_failed',
        event.occurredAt,
      );
      return marked.status === 'conflict'
        ? { status: 'already_processed' }
        : { status: 'payment_failed' };
    }

    const order = await this.orders.getOrderById(payment.orderId);
    if (order === undefined) {
      throw new Error('expected order row for payment');
    }
    if (
      event.orderId !== payment.orderId ||
      event.currency !== payment.currency ||
      event.amountCents !== order.totalCents
    ) {
      return this.quarantine(payment.providerIntentId, 'EVENT_MISMATCH', event.occurredAt);
    }

    const transitioned = await this.orders.transitionOrderStatus({
      orderId: order.id,
      from: 'payment_pending',
      to: 'paid',
      kind: 'status_changed',
      occurredAt: event.occurredAt,
      now: event.occurredAt,
    });
    if (transitioned.status === 'transitioned') {
      const marked = await this.payments.markSucceeded(payment.providerIntentId, event.occurredAt);
      return marked.status === 'conflict' ? { status: 'already_processed' } : { status: 'paid' };
    }

    // The order moved concurrently (duplicate event or the expiry sweep).
    const current = await this.orders.getOrderById(order.id);
    if (current === undefined) {
      throw new Error('expected order row for payment');
    }
    if (current.status === 'paid') {
      const marked = await this.payments.markSucceeded(payment.providerIntentId, event.occurredAt);
      return marked.status === 'conflict' ? { status: 'already_processed' } : { status: 'paid' };
    }
    if (current.status === 'expired') {
      return this.handleLatePayment(payment.providerIntentId, event);
    }
    return this.quarantine(payment.providerIntentId, 'UNEXPECTED_ORDER_STATUS', event.occurredAt);
  }

  // T3a: the payment succeeded after the reservation expired. Re-reserve the
  // stock and mark paid, or mark refunded when the listing is gone; the
  // refund ledger itself ships with TD.5 (documented deviation).
  private async handleLatePayment(
    providerIntentId: string,
    event: NormalizedPaymentEvent,
  ): Promise<PaymentEventResult> {
    const result = await this.orders.reReserveAndMarkPaid({
      orderId: event.orderId,
      occurredAt: event.occurredAt,
      now: event.occurredAt,
    });
    if (result.status === 'conflict') {
      const current = await this.orders.getOrderById(event.orderId);
      if (current === undefined) {
        throw new Error('expected order row for payment');
      }
      if (current.status !== 'paid' && current.status !== 'refunded') {
        return this.quarantine(providerIntentId, 'UNEXPECTED_ORDER_STATUS', event.occurredAt);
      }
      const marked = await this.payments.markSucceeded(providerIntentId, event.occurredAt);
      if (marked.status === 'conflict') {
        return { status: 'already_processed' };
      }
      return current.status === 'refunded' ? { status: 'refunded' } : { status: 'paid' };
    }
    const marked = await this.payments.markSucceeded(providerIntentId, event.occurredAt);
    if (marked.status === 'conflict') {
      return { status: 'already_processed' };
    }
    return result.status === 'refunded' ? { status: 'refunded' } : { status: 'paid' };
  }

  private async quarantine(
    providerIntentId: string,
    failureCode: string,
    occurredAt: Date,
  ): Promise<PaymentEventResult> {
    const marked = await this.payments.markRequiresReview(
      providerIntentId,
      failureCode,
      occurredAt,
    );
    return marked.status === 'conflict'
      ? { status: 'already_processed' }
      : { status: 'quarantined' };
  }
}
