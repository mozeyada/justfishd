import { classifyDocumentExpiry, evaluateSellerDocumentReadiness } from '@justfishd/domain';
import type { SellerDocumentKind, SellerStatus } from '@justfishd/domain';
import { AppError, type SellerEligibilityResponse } from '@justfishd/contracts';

export interface SellerEligibilityActor {
  userId: string;
}

export interface SellerAccountResolverPort {
  getSellerAccountIdByUser(userId: string): Promise<string | undefined>;
}

export interface SellerStatusRepositoryPort {
  getStatus(sellerAccountId: string): Promise<SellerStatus | undefined>;
}

export interface SellerDocumentRepositoryPort {
  listBySeller(
    sellerAccountId: string,
  ): Promise<Array<{ kind: SellerDocumentKind; validUntil: Date }>>;
}

export interface SellerEligibilityServicePort {
  get(actor: SellerEligibilityActor): Promise<SellerEligibilityResponse>;
}

// Seller-level readiness (TB.5): account approval plus required-document
// expiry, classified with the 30-day alert window. Listing-level blockers
// (species symbol, pickup point) surface at publish time, where the listing
// provides the context.
export class SellerEligibilityService implements SellerEligibilityServicePort {
  constructor(
    private readonly membership: SellerAccountResolverPort,
    private readonly sellers: SellerStatusRepositoryPort,
    private readonly documents: SellerDocumentRepositoryPort,
  ) {}

  async get(actor: SellerEligibilityActor): Promise<SellerEligibilityResponse> {
    const sellerAccountId = await this.membership.getSellerAccountIdByUser(actor.userId);
    if (sellerAccountId === undefined) {
      throw new AppError('NOT_FOUND', 'Seller account not found');
    }
    // Deny by default: a missing account row is never treated as approved.
    const sellerStatus = (await this.sellers.getStatus(sellerAccountId)) ?? 'draft';
    const rows = await this.documents.listBySeller(sellerAccountId);
    const now = new Date();

    const result = evaluateSellerDocumentReadiness({
      sellerStatus,
      documents: rows,
      now,
    });

    return {
      sellerApproved: sellerStatus === 'approved',
      publishAllowed: result.allowed,
      blockers: result.blockers.map((blocker) => ({
        code: blocker.code,
        kind: blocker.kind ?? null,
      })),
      documents: rows.map((row) => ({
        kind: row.kind,
        validUntil: row.validUntil.toISOString(),
        status: classifyDocumentExpiry(row.validUntil, now),
      })),
    };
  }
}
