import type { SessionIdentity } from '../ports/identity-provider.js';

export type Role = 'founder' | 'seller' | 'buyer';

export interface SellerMembershipRepositoryPort {
  isApprovedMember(userId: string): Promise<boolean>;
}

export interface FounderAllowlist {
  readonly userIds: ReadonlySet<string>;
  readonly emails: ReadonlySet<string>;
}

// Entries containing '@' are emails (matched case-insensitively); everything
// else is a Clerk userId. Whitespace and empty entries are ignored.
export function parseFounderAllowlist(raw: string | undefined): FounderAllowlist {
  const userIds = new Set<string>();
  const emails = new Set<string>();
  for (const entry of (raw ?? '').split(',')) {
    const trimmed = entry.trim();
    if (trimmed === '') {
      continue;
    }
    if (trimmed.includes('@')) {
      emails.add(trimmed.toLowerCase());
    } else {
      userIds.add(trimmed);
    }
  }
  return { userIds, emails };
}

export class RoleResolver {
  constructor(
    private readonly membership: SellerMembershipRepositoryPort,
    private readonly founders: FounderAllowlist,
  ) {}

  async resolve(session: SessionIdentity): Promise<Role> {
    if (
      this.founders.userIds.has(session.userId) ||
      this.founders.emails.has(session.email.toLowerCase())
    ) {
      return 'founder';
    }
    if (await this.membership.isApprovedMember(session.userId)) {
      return 'seller';
    }
    return 'buyer';
  }
}
