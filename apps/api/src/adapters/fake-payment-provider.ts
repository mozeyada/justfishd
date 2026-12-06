import { createHash } from 'node:crypto';

import type { PaymentsRepositoryPort } from '../repositories/payments-repository.js';
import type {
  NormalizedPaymentEvent,
  PaymentEventListener,
  PaymentIntentDraft,
  PaymentProviderPort,
  PaymentState,
} from '../ports/payment-provider.js';

// Stage C fake (TECH-DESIGN §9): DB-backed and deterministic. Intent ids
// derive from the idempotency key so the same checkout replays the same
// intent, while the one-pending-per-order index guards concurrent checkouts.
// simulatePayment settles only pending intents and emits normalized events,
// so the webhook handling path is exercised end to end before Stripe exists.
export class FakePaymentProvider implements PaymentProviderPort {
  private readonly listeners: PaymentEventListener[] = [];

  constructor(
    private readonly payments: PaymentsRepositoryPort,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async createPaymentIntent(draft: PaymentIntentDraft): Promise<{ providerIntentId: string }> {
    const providerIntentId = `fake_${createHash('sha256').update(draft.idempotencyKey).digest('hex').slice(0, 32)}`;
    const result = await this.payments.create({
      orderId: draft.orderId,
      provider: 'fake',
      providerIntentId,
      amountCents: draft.amountCents,
      currency: draft.currency,
      method: draft.method,
      now: this.now(),
    });
    return { providerIntentId: result.row.providerIntentId };
  }

  async simulatePayment(
    providerIntentId: string,
    outcome: 'succeeded' | 'failed',
  ): Promise<{ status: 'simulated' } | { status: 'not_pending' }> {
    const payment = await this.payments.findByProviderIntent(providerIntentId);
    if (payment === undefined || payment.status !== 'pending') {
      return { status: 'not_pending' };
    }
    const event: NormalizedPaymentEvent = {
      type: outcome === 'succeeded' ? 'payment_intent.succeeded' : 'payment_intent.failed',
      providerIntentId,
      orderId: payment.orderId,
      amountCents: payment.amountCents,
      currency: payment.currency,
      occurredAt: this.now(),
      ...(outcome === 'failed' ? { failureCode: 'simulated_failure' } : {}),
    };
    for (const listener of this.listeners) {
      await listener(event);
    }
    return { status: 'simulated' };
  }

  async getPaymentState(providerIntentId: string): Promise<PaymentState | undefined> {
    const payment = await this.payments.findByProviderIntent(providerIntentId);
    if (payment === undefined) {
      return undefined;
    }
    return {
      providerIntentId: payment.providerIntentId,
      orderId: payment.orderId,
      amountCents: payment.amountCents,
      currency: payment.currency,
      method: payment.method,
      status: payment.status,
      failureCode: payment.failureCode,
    };
  }

  onEvent(listener: PaymentEventListener): void {
    this.listeners.push(listener);
  }
}
