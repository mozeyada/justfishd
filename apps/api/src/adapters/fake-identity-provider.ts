import { AppError } from '@justfishd/contracts';

import type { IdentityProviderPort, SessionIdentity } from '../ports/identity-provider.js';

const DEV_IDENTITIES: Readonly<Record<string, SessionIdentity>> = {
  fake_buyer_alice: { userId: 'fake_user_alice', email: 'alice@example.com' },
  fake_seller_sam: { userId: 'fake_user_sam', email: 'sam@example.com' },
  fake_founder_zee: { userId: 'fake_user_zee', email: 'zee@example.com' },
};

export class FakeIdentityProvider implements IdentityProviderPort {
  constructor(
    private readonly identities: Readonly<Record<string, SessionIdentity>> = DEV_IDENTITIES,
  ) {}

  verifySession(token: string): Promise<SessionIdentity> {
    const identity = this.identities[token];
    if (identity === undefined) {
      return Promise.reject(new AppError('UNAUTHORIZED', 'Invalid session token'));
    }
    return Promise.resolve(identity);
  }
}
