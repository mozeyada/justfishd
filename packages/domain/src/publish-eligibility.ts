import { isDocumentExpired } from './documents.js';
import type { SellerDocumentKind } from './documents.js';
import type { PickupPointStatus } from './pickup-point.js';
import type { SellerStatus } from './seller.js';

// TB.5 publish gate (ROADMAP Stage B acceptance): only approved sellers with
// current required documents, a permitted species and an approved,
// seller-linked pickup point can publish. Linkage itself is enforced by the
// ownership-pinned repository query, not here.
export const EXPIRY_ALERT_DAYS = 30;

// V-FISHER (28 November 2026): every seller must hold a primary commercial
// fishing licence (fishing authority), a commercial fisher licence and an
// active Safe Food seafood accreditation. Pickup permission is per-point
// evidence handled by the point approval flow, so it is not a publish
// requirement.
export const REQUIRED_PUBLISH_DOCUMENT_KINDS: readonly SellerDocumentKind[] = [
  'fishing_authority',
  'fisher_licence',
  'safe_food_accreditation',
];

export const PUBLISH_BLOCKER_CODES = [
  'seller_not_approved',
  'document_missing',
  'document_expired',
  'species_not_permitted',
  'pickup_point_not_approved',
  'pickup_point_not_linked',
] as const;
export type PublishBlockerCode = (typeof PUBLISH_BLOCKER_CODES)[number];

export interface PublishBlocker {
  readonly code: PublishBlockerCode;
  readonly kind?: SellerDocumentKind;
}

export interface PublishEligibilityInput {
  readonly sellerStatus: SellerStatus;
  readonly documents: ReadonlyArray<{
    readonly kind: SellerDocumentKind;
    readonly validUntil: Date;
  }>;
  readonly vesselSymbols: readonly string[];
  readonly speciesSymbol: string | null;
  readonly pickupPointStatus: PickupPointStatus;
  readonly pickupPointLinked: boolean;
  readonly now: Date;
}

export interface PublishEligibilityResult {
  readonly allowed: boolean;
  readonly blockers: readonly PublishBlocker[];
}

// Seller-level readiness (the eligibility endpoint): approved account plus
// current required documents. Listing-level checks (species symbol, pickup
// point) surface at publish time.
export function evaluateSellerDocumentReadiness(input: {
  readonly sellerStatus: SellerStatus;
  readonly documents: ReadonlyArray<{
    readonly kind: SellerDocumentKind;
    readonly validUntil: Date;
  }>;
  readonly now: Date;
}): PublishEligibilityResult {
  const blockers: PublishBlocker[] = [];

  if (input.sellerStatus !== 'approved') {
    blockers.push({ code: 'seller_not_approved' });
  }

  for (const kind of REQUIRED_PUBLISH_DOCUMENT_KINDS) {
    const documents = input.documents.filter((document) => document.kind === kind);
    const current = documents.some(
      (document) => !isDocumentExpired(document.validUntil, input.now),
    );
    if (documents.length === 0) {
      blockers.push({ code: 'document_missing', kind });
    } else if (!current) {
      blockers.push({ code: 'document_expired', kind });
    }
  }

  return { allowed: blockers.length === 0, blockers };
}

// A species without a recorded symbol is never permitted (deny by default);
// the founder records symbols on species and vessels (V-FISHER).
export function evaluatePublishEligibility(
  input: PublishEligibilityInput,
): PublishEligibilityResult {
  const blockers: PublishBlocker[] = [...evaluateSellerDocumentReadiness(input).blockers];

  const speciesPermitted =
    input.speciesSymbol !== null && input.vesselSymbols.includes(input.speciesSymbol);
  if (!speciesPermitted) {
    blockers.push({ code: 'species_not_permitted' });
  }

  if (!input.pickupPointLinked) {
    blockers.push({ code: 'pickup_point_not_linked' });
  }

  if (input.pickupPointStatus !== 'approved') {
    blockers.push({ code: 'pickup_point_not_approved' });
  }

  return { allowed: blockers.length === 0, blockers };
}

export const DOCUMENT_EXPIRY_STATUSES = ['valid', 'expiring', 'expired'] as const;
export type DocumentExpiryStatus = (typeof DOCUMENT_EXPIRY_STATUSES)[number];

// The 30-day alert window comes from the ROADMAP jobs table (document_expiry:
// "Alert 30 days before valid_until; block new listings after expiry").
export function classifyDocumentExpiry(validUntil: Date, now: Date): DocumentExpiryStatus {
  if (isDocumentExpired(validUntil, now)) {
    return 'expired';
  }
  const alertWindowStart = validUntil.getTime() - EXPIRY_ALERT_DAYS * 86_400_000;
  return now.getTime() >= alertWindowStart ? 'expiring' : 'valid';
}
