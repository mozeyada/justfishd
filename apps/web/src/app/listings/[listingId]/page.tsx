'use client';

import { SignInButton, useAuth } from '@clerk/nextjs';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { use, useRef, useState } from 'react';

import { createOrder, errorMessageOf, getPublicListing } from '../../../lib/api';
import {
  formatAudCents,
  formatGrams,
  formatPerKg,
  formatPickupWindow,
  itemTotalCentsOf,
} from '../../../lib/format';

interface ListingDetailPageProps {
  params: Promise<{ listingId: string }>;
}

export default function ListingDetailPage({ params }: ListingDetailPageProps) {
  const { listingId } = use(params);
  const router = useRouter();
  const { isLoaded, isSignedIn, getToken } = useAuth();

  const query = useQuery({
    queryKey: ['listing', listingId],
    queryFn: () => getPublicListing(listingId),
  });

  const [grams, setGrams] = useState<number | undefined>(undefined);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Same key across retries of the same reservation (TC.1 idempotency);
  // regenerated whenever the buyer changes the requested grams.
  const idempotency = useRef<{ key: string; grams: number } | null>(null);

  const listing = query.data;

  async function reserve(): Promise<void> {
    if (listing === undefined || grams === undefined) return;
    const token = await getToken();
    if (token === null) return;

    let key = idempotency.current;
    if (key === null || key.grams !== grams) {
      key = { key: crypto.randomUUID(), grams };
      idempotency.current = key;
    }

    setSubmitting(true);
    setError(null);
    try {
      const order = await createOrder({
        body: { listingId: listing.id, grams },
        idempotencyKey: key.key,
        token,
      });
      router.push(`/orders/${order.id}`);
    } catch (cause) {
      setError(errorMessageOf(cause));
      setSubmitting(false);
    }
  }

  return (
    <main className="mx-auto max-w-3xl px-6 py-10">
      {query.isPending ? (
        <p className="text-gray-600">Loading…</p>
      ) : query.isError ? (
        <p className="text-red-700">{errorMessageOf(query.error)}</p>
      ) : listing === undefined ? null : (
        <>
          <h1 className="text-2xl font-semibold">{listing.speciesName}</h1>
          <p className="mt-1 text-gray-700">
            {listing.vesselName}
            {listing.boatMark ? ` · ${listing.boatMark}` : ''}
            {listing.boatName ? ` · ${listing.boatName}` : ''}
            {' · '}
            {listing.sellerDisplayName}
          </p>

          <div className="mt-6 grid gap-6 sm:grid-cols-2">
            <section className="rounded-lg border border-gray-200 p-4">
              <h2 className="font-semibold">Price</h2>
              <p className="mt-1 text-2xl text-blue-800">{formatPerKg(listing.pricePerKgCents)}</p>
              {listing.sizeNote !== null && (
                <p className="mt-1 text-sm text-gray-700">{listing.sizeNote}</p>
              )}
              <p className="mt-2 text-sm text-gray-700">
                {formatGrams(listing.availableGrams)} available · minimum order{' '}
                {formatGrams(listing.minGrams)}
              </p>
            </section>

            <section className="rounded-lg border border-gray-200 p-4">
              <h2 className="font-semibold">Pickup</h2>
              <p className="mt-1 text-gray-700">{listing.pickupPointName}</p>
              <p className="text-sm text-gray-600">{listing.pickupPointAddress}</p>
              <p className="mt-2 text-sm text-gray-700">
                {formatPickupWindow(listing.pickupWindowStart, listing.pickupWindowEnd)}
              </p>
            </section>
          </div>

          <section className="mt-6 rounded-lg border border-gray-200 p-4">
            <h2 className="font-semibold">Details</h2>
            <dl className="mt-2 text-sm text-gray-700">
              <div className="flex gap-2">
                <dt className="w-28 shrink-0 text-gray-500">Method</dt>
                <dd>{listing.method}</dd>
              </div>
              <div className="mt-1 flex gap-2">
                <dt className="w-28 shrink-0 text-gray-500">Area</dt>
                <dd>{listing.area}</dd>
              </div>
              {listing.port !== null && (
                <div className="mt-1 flex gap-2">
                  <dt className="w-28 shrink-0 text-gray-500">Port</dt>
                  <dd>{listing.port}</dd>
                </div>
              )}
            </dl>
            {listing.handlingNote !== null && (
              <p className="mt-3 text-sm text-gray-700">
                <span className="font-medium">Handling: </span>
                {listing.handlingNote}
              </p>
            )}
            {listing.cookingTip !== null && (
              <p className="mt-2 text-sm text-gray-700">
                <span className="font-medium">Cooking tip: </span>
                {listing.cookingTip}
              </p>
            )}
            {listing.bio !== null && <p className="mt-2 text-sm text-gray-700">{listing.bio}</p>}
          </section>

          <section className="mt-6 rounded-lg border border-gray-200 p-4">
            <h2 className="font-semibold">Reserve</h2>
            {!isLoaded ? (
              <p className="mt-2 text-gray-600">Loading…</p>
            ) : !isSignedIn ? (
              <p className="mt-2 text-gray-700">
                Sign in to reserve.{' '}
                <span className="text-blue-700 underline">
                  <SignInButton />
                </span>
              </p>
            ) : (
              <>
                <label className="mt-2 block text-sm text-gray-700" htmlFor="grams">
                  Amount (100 g steps, {formatGrams(listing.minGrams)}–
                  {formatGrams(listing.availableGrams)})
                </label>
                <input
                  id="grams"
                  type="number"
                  min={listing.minGrams}
                  max={listing.availableGrams}
                  step={100}
                  className="mt-1 rounded-md border border-gray-300 px-3 py-2"
                  value={grams ?? ''}
                  onChange={(event) => setGrams(event.target.valueAsNumber || undefined)}
                />
                <p className="mt-2 text-sm text-gray-700">
                  {grams !== undefined && grams >= listing.minGrams ? (
                    <>
                      Item total: {formatAudCents(itemTotalCentsOf(listing.pricePerKgCents, grams))}
                    </>
                  ) : (
                    'Enter an amount to see the total.'
                  )}
                </p>
                <button
                  type="button"
                  className="mt-3 rounded-md bg-blue-700 px-5 py-2 font-medium text-white hover:bg-blue-800 disabled:opacity-50"
                  disabled={
                    submitting ||
                    grams === undefined ||
                    grams < listing.minGrams ||
                    grams > listing.availableGrams ||
                    grams % 100 !== 0
                  }
                  onClick={() => void reserve()}
                >
                  {submitting ? 'Reserving…' : 'Reserve'}
                </button>
                {error !== null && <p className="mt-2 text-sm text-red-700">{error}</p>}
              </>
            )}
          </section>
        </>
      )}
    </main>
  );
}
