import type { SellerMembershipRepositoryPort } from '../services/role-resolver.js';

// Stage A stand-in: the real Postgres membership check arrives with TB.1,
// when the seller_accounts/seller_members tables are created (Stage B).
export class FakeSellerMembershipRepository implements SellerMembershipRepositoryPort {
  private readonly members: ReadonlySet<string>;

  constructor(memberIds: Iterable<string> = ['fake_user_sam']) {
    this.members = new Set(memberIds);
  }

  isApprovedMember(userId: string): Promise<boolean> {
    return Promise.resolve(this.members.has(userId));
  }
}
