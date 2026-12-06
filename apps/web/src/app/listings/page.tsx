'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';

import { errorMessageOf, listPublicListings } from '../../lib/api';
import { formatGrams, formatPerKg, formatPickupWindow } from '../../lib/format';

export default function ListingsPage() {
  const [pages, setPages] = useState<string[]>([]);
  const query = useQuery({
    queryKey: ['listings', pages],
    queryFn: () => listPublicListings({ cursor: pages.at(-1), limit: 20 }),
  });

  const listings = query.data?.listings ?? [];
  const nextCursor = query.data?.nextCursor ?? null;

  return (
    <main className="mx-auto max-w-4xl px-6 py-10">
      <h1 className="text-2xl font-semibold">Today&apos;s catch</h1>

      {query.isPending ? (
        <p className="mt-6 text-gray-600">Loading listings…</p>
      ) : query.isError ? (
        <p className="mt-6 text-red-700">{errorMessageOf(query.error)}</p>
      ) : listings.length === 0 ? (
        <p className="mt-6 text-gray-600">No fish on the board right now. Check back soon.</p>
      ) : (
        <ul className="mt-6 grid gap-4 sm:grid-cols-2">
          {listings.map((listing) => (
            <li key={listing.id}>
              <Link
                href={`/listings/${listing.id}`}
                className="block rounded-lg border border-gray-200 p-4 hover:border-blue-600"
              >
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-lg font-semibold">{listing.speciesName}</span>
                  <span className="font-medium text-blue-800">
                    {formatPerKg(listing.pricePerKgCents)}
                  </span>
                </div>
                <p className="mt-1 text-sm text-gray-700">
                  {listing.vesselName}
                  {listing.boatMark ? ` · ${listing.boatMark}` : ''}
                  {listing.boatName ? ` · ${listing.boatName}` : ''}
                </p>
                <p className="mt-1 text-sm text-gray-700">
                  {formatGrams(listing.availableGrams)} available · min{' '}
                  {formatGrams(listing.minGrams)}
                </p>
                <p className="mt-1 text-sm text-gray-700">
                  Pickup: {listing.pickupPointName} ·{' '}
                  {formatPickupWindow(listing.pickupWindowStart, listing.pickupWindowEnd)}
                </p>
              </Link>
            </li>
          ))}
        </ul>
      )}

      {nextCursor !== null && (
        <div className="mt-6">
          <button
            type="button"
            className="rounded-md border border-gray-300 px-4 py-2 text-sm font-medium hover:border-blue-600"
            onClick={() => setPages((current) => [...current, nextCursor])}
            disabled={query.isFetching}
          >
            {query.isFetching ? 'Loading…' : 'Load more'}
          </button>
        </div>
      )}
    </main>
  );
}
