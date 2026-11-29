export const LISTING_STATUSES = ['draft', 'published', 'closed', 'cancelled'] as const;
export type ListingStatus = (typeof LISTING_STATUSES)[number];

// Seller-managed listing lifecycle (TB.4). A draft is either published or
// cancelled; a published listing ends as closed (sold out / window passed —
// also the close_listings job) or cancelled (seller withdraws it). Closed and
// cancelled are terminal; a new listing is a new row.
const LISTING_TRANSITIONS: Readonly<Record<ListingStatus, readonly ListingStatus[]>> = {
  draft: ['published', 'cancelled'],
  published: ['closed', 'cancelled'],
  closed: [],
  cancelled: [],
};

export function canTransitionListing(from: ListingStatus, to: ListingStatus): boolean {
  return LISTING_TRANSITIONS[from].includes(to);
}
