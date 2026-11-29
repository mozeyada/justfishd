import { AppError, type SellerProfile, type SellerProfileBody } from '@justfishd/contracts';

import type { SellerProfileRow } from '../repositories/seller-profile-repository.js';

export interface SellerAccountResolverPort {
  getSellerAccountIdByUser(userId: string): Promise<string | undefined>;
}

export interface SellerProfileRepositoryPort {
  getProfile(sellerAccountId: string): Promise<SellerProfileRow | undefined>;
  updateProfile(
    sellerAccountId: string,
    input: {
      displayName: string;
      tradingName: string | null;
      boatName: string | null;
      port: string | null;
      primaryMethod: 'line' | 'net' | 'other';
      bio: string | null;
      cancelCutoffHours: number;
      cancelPenaltyCents: bigint;
    },
  ): Promise<SellerProfileRow | undefined>;
}

export interface ProfileServicePort {
  getOwn(userId: string): Promise<SellerProfile>;
  update(userId: string, body: SellerProfileBody): Promise<SellerProfile>;
}

function toProfile(row: SellerProfileRow): SellerProfile {
  return {
    displayName: row.displayName,
    tradingName: row.tradingName,
    boatName: row.boatName,
    port: row.port,
    primaryMethod: row.primaryMethod,
    bio: row.bio,
    cancelCutoffHours: row.cancelCutoffHours,
    cancelPenaltyCents: Number(row.cancelPenaltyCents),
    abn: row.abn,
    legalName: row.legalName,
    status: row.status,
  };
}

export class ProfileService implements ProfileServicePort {
  constructor(
    private readonly repository: SellerProfileRepositoryPort,
    private readonly membership: SellerAccountResolverPort,
  ) {}

  async getOwn(userId: string): Promise<SellerProfile> {
    const sellerAccountId = await this.resolveSellerAccountId(userId);
    const row = await this.repository.getProfile(sellerAccountId);
    if (row === undefined) {
      throw new AppError('NOT_FOUND', 'Seller account not found');
    }
    return toProfile(row);
  }

  async update(userId: string, body: SellerProfileBody): Promise<SellerProfile> {
    const sellerAccountId = await this.resolveSellerAccountId(userId);
    const row = await this.repository.updateProfile(sellerAccountId, {
      displayName: body.displayName,
      tradingName: body.tradingName,
      boatName: body.boatName,
      port: body.port,
      primaryMethod: body.primaryMethod,
      bio: body.bio,
      cancelCutoffHours: body.cancelCutoffHours,
      cancelPenaltyCents: BigInt(body.cancelPenaltyCents),
    });
    if (row === undefined) {
      throw new AppError('NOT_FOUND', 'Seller account not found');
    }
    return toProfile(row);
  }

  private async resolveSellerAccountId(userId: string): Promise<string> {
    const sellerAccountId = await this.membership.getSellerAccountIdByUser(userId);
    if (sellerAccountId === undefined) {
      throw new AppError('NOT_FOUND', 'Seller account not found');
    }
    return sellerAccountId;
  }
}
