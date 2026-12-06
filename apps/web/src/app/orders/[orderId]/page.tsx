'use client';

import { SignInButton, useAuth } from '@clerk/nextjs';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState, use } from 'react';

import type { CheckoutResponse, OrderStatusDto } from '@justfishd/contracts';

import { checkoutOrder, errorMessageOf, getOrder, payOrder } from '../../../lib/api';
import {
  formatAudCents,
  formatBrisbaneDateTime,
  formatGrams,
  formatPickupWindow,
} from '../../../lib/format';

const STATUS_LABELS: Record<OrderStatusDto, string> = {
  payment_pending: 'Awaiting payment',
  expired: 'Reservation expired',
  paid: 'Paid',
  ready: 'Ready for pickup',
  collected: 'Collected',
  transfer_pending: 'Seller payout pending',
  transferred: 'Seller paid out',
  cancelled: 'Cancelled',
  refunded: 'Refunded',
};

interface OrderPageProps {
  params: Promise<{ orderId: string }>;
}

function formatRemaining(remainingMs: number): string {
  if (remainingMs <= 0) return '0:00';
  const totalSeconds = Math.ceil(remainingMs / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

export default function OrderPage({ params }: OrderPageProps) {
  const { orderId } = use(params);
  const { isLoaded, isSignedIn, getToken } = useAuth();
  const queryClient = useQueryClient();

  const orderQuery = useQuery({
    queryKey: ['order', orderId],
    queryFn: async () => {
      const token = await getToken();
      if (token === null) throw new Error('Not signed in');
      return getOrder({ orderId, token });
    },
    enabled: isSignedIn === true,
  });

  const [checkout, setCheckout] = useState<CheckoutResponse | null>(null);
  const [busy, setBusy] = useState<'checkout' | 'pay' | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Stable key across checkout retries of the same order (idempotency).
  const checkoutKey = useRef<string | null>(null);

  const order = orderQuery.data;
  const paymentPending = order?.status === 'payment_pending';
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!paymentPending) return;
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [paymentPending]);

  const remainingMs =
    order !== undefined && paymentPending
      ? new Date(order.reservationExpiresAt).getTime() - nowMs
      : 0;

  // Refetch once when the countdown reaches zero so the status flips to
  // expired as soon as the server settles it (guarded per expiresAt so the
  // ticking clock does not refetch every second).
  const expiryInvalidated = useRef<string | null>(null);
  useEffect(() => {
    if (order === undefined || !paymentPending) return;
    if (new Date(order.reservationExpiresAt).getTime() - nowMs > 0) return;
    if (expiryInvalidated.current === order.reservationExpiresAt) return;
    expiryInvalidated.current = order.reservationExpiresAt;
    void queryClient.invalidateQueries({ queryKey: ['order', orderId] });
  }, [paymentPending, order, nowMs, queryClient, orderId]);

  async function runCheckout(): Promise<void> {
    const token = await getToken();
    if (token === null || order === undefined) return;
    if (checkoutKey.current === null) checkoutKey.current = crypto.randomUUID();
    setBusy('checkout');
    setError(null);
    try {
      setCheckout(await checkoutOrder({ orderId, idempotencyKey: checkoutKey.current, token }));
    } catch (cause) {
      setError(errorMessageOf(cause));
    } finally {
      setBusy(null);
    }
  }

  async function runPay(outcome: 'succeeded' | 'failed'): Promise<void> {
    const token = await getToken();
    if (token === null) return;
    setBusy('pay');
    setError(null);
    try {
      await payOrder({ orderId, outcome, token });
      setCheckout(null);
      await queryClient.invalidateQueries({ queryKey: ['order', orderId] });
    } catch (cause) {
      setError(errorMessageOf(cause));
    } finally {
      setBusy(null);
    }
  }

  return (
    <main className="mx-auto max-w-3xl px-6 py-10">
      {!isLoaded ? (
        <p className="text-gray-600">Loading…</p>
      ) : !isSignedIn ? (
        <p className="text-gray-700">
          Sign in to view your order.{' '}
          <span className="text-blue-700 underline">
            <SignInButton />
          </span>
        </p>
      ) : orderQuery.isPending ? (
        <p className="text-gray-600">Loading order…</p>
      ) : orderQuery.isError ? (
        <p className="text-red-700">{errorMessageOf(orderQuery.error)}</p>
      ) : order === undefined ? null : (
        <>
          <h1 className="text-2xl font-semibold">Order</h1>
          <p className="mt-1 text-gray-700">
            {order.speciesName} · {formatGrams(order.grams)} · {formatAudCents(order.totalCents)}
          </p>

          <div className="mt-6 grid gap-4 sm:grid-cols-2">
            <section className="rounded-lg border border-gray-200 p-4">
              <h2 className="font-semibold">Status</h2>
              <p className="mt-1 text-lg text-blue-800">{STATUS_LABELS[order.status]}</p>
              {paymentPending && (
                <p className="mt-2 text-sm text-gray-700">
                  Pay within <span className="font-medium">{formatRemaining(remainingMs)}</span> or
                  the reservation is released.
                </p>
              )}
            </section>

            <section className="rounded-lg border border-gray-200 p-4">
              <h2 className="font-semibold">Pickup</h2>
              <p className="mt-1 text-gray-700">{order.pickupPointName}</p>
              <p className="text-sm text-gray-600">{order.pickupPointAddress}</p>
              <p className="mt-2 text-sm text-gray-700">
                {formatPickupWindow(order.pickupWindowStart, order.pickupWindowEnd)}
              </p>
              <p className="mt-1 text-sm text-gray-500">
                Ordered {formatBrisbaneDateTime(order.createdAt)}
              </p>
            </section>
          </div>

          {paymentPending && (
            <section className="mt-6 rounded-lg border border-gray-200 p-4">
              <h2 className="font-semibold">Payment (Stage C simulation)</h2>
              {checkout === null ? (
                <button
                  type="button"
                  className="mt-2 rounded-md bg-blue-700 px-5 py-2 font-medium text-white hover:bg-blue-800 disabled:opacity-50"
                  disabled={busy !== null}
                  onClick={() => void runCheckout()}
                >
                  {busy === 'checkout' ? 'Starting checkout…' : 'Checkout'}
                </button>
              ) : (
                <>
                  <p className="mt-2 text-sm text-gray-700">
                    Intent {checkout.providerIntentId} · {formatAudCents(checkout.amountCents)}{' '}
                    {checkout.currency.toUpperCase()}
                    {checkout.method !== null ? ` · ${checkout.method}` : ''} · {checkout.status}
                  </p>
                  <div className="mt-3 flex gap-3">
                    <button
                      type="button"
                      className="rounded-md bg-green-700 px-4 py-2 text-sm font-medium text-white hover:bg-green-800 disabled:opacity-50"
                      disabled={busy !== null}
                      onClick={() => void runPay('succeeded')}
                    >
                      Simulate success
                    </button>
                    <button
                      type="button"
                      className="rounded-md bg-red-700 px-4 py-2 text-sm font-medium text-white hover:bg-red-800 disabled:opacity-50"
                      disabled={busy !== null}
                      onClick={() => void runPay('failed')}
                    >
                      Simulate failure
                    </button>
                  </div>
                </>
              )}
              {error !== null && <p className="mt-2 text-sm text-red-700">{error}</p>}
            </section>
          )}
        </>
      )}
    </main>
  );
}
