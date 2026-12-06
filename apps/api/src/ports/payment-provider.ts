import type { PaymentMethod, PaymentStatus } from '@justfishd/domain';

export type NormalizedPaymentEventType = 'payment_intent.succeeded' | 'payment_intent.failed';

// The only provider-shaped truth services may consume (T2: verified provider
// events — never browser input — mark payments). The fake emits these
// directly; Stripe webhooks (Stage D) normalize into the same shape.
export interface NormalizedPaymentEvent {
  type: NormalizedPaymentEventType;
  providerIntentId: string;
  orderId: string;
  amountCents: bigint;
  currency: string;
  occurredAt: Date;
  failureCode?: string;
}

export interface PaymentIntentDraft {
  orderId: string;
  amountCents: bigint;
  currency: string;
  method: PaymentMethod | null;
  // Provider-level idempotency: the same key must return the same intent.
  idempotencyKey: string;
}

export interface PaymentState {
  providerIntentId: string;
  orderId: string;
  amountCents: bigint;
  currency: string;
  method: PaymentMethod | null;
  status: PaymentStatus;
  failureCode: string | null;
}

export type PaymentEventListener = (event: NormalizedPaymentEvent) => Promise<void> | void;

// TECH-DESIGN §9. simulatePayment is the Stage C fake-only surface that
// drives deterministic settlement so the real event-handling path runs end
// to end; Stage D replaces it with Stripe-hosted UI collection plus verified
// webhooks.
export interface PaymentProviderPort {
  createPaymentIntent(draft: PaymentIntentDraft): Promise<{ providerIntentId: string }>;
  simulatePayment(
    providerIntentId: string,
    outcome: 'succeeded' | 'failed',
  ): Promise<{ status: 'simulated' } | { status: 'not_pending' }>;
  getPaymentState(providerIntentId: string): Promise<PaymentState | undefined>;
  onEvent(listener: PaymentEventListener): void;
}
