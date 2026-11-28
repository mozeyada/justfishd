import { createClerkClient, verifyToken, type VerifyTokenOptions } from '@clerk/backend';
import { AppError } from '@justfishd/contracts';

import type { IdentityProviderPort, SessionIdentity } from '../ports/identity-provider.js';

interface SessionClaims {
  sub: string;
  email?: unknown;
}

export interface ClerkIdentityProviderOptions {
  secretKey: string;
  authorizedParties: string[];
}

export interface ClerkIdentityProviderDeps {
  verify?: (token: string, options: VerifyTokenOptions) => Promise<SessionClaims>;
  fetchUserEmail?: (userId: string) => Promise<string | undefined>;
}

export class ClerkIdentityProvider implements IdentityProviderPort {
  private readonly verify: (token: string) => Promise<SessionClaims>;
  private readonly fetchUserEmail: (userId: string) => Promise<string | undefined>;

  constructor(options: ClerkIdentityProviderOptions, deps: ClerkIdentityProviderDeps = {}) {
    this.verify = (token) => deps.verify?.(token, options) ?? verifyToken(token, options);
    const client = createClerkClient({ secretKey: options.secretKey });
    this.fetchUserEmail =
      deps.fetchUserEmail ??
      (async (userId) => (await client.users.getUser(userId)).primaryEmailAddress?.emailAddress);
  }

  async verifySession(token: string): Promise<SessionIdentity> {
    let claims: SessionClaims;
    try {
      claims = await this.verify(token);
    } catch (error) {
      // Any verification failure (malformed, expired, wrong azp, JWKS fetch) denies the request.
      throw new AppError('UNAUTHORIZED', 'Invalid session token', { cause: error });
    }

    const emailClaim = claims.email;
    if (typeof emailClaim === 'string' && emailClaim !== '') {
      return { userId: claims.sub, email: emailClaim };
    }

    const email = await this.fetchUserEmail(claims.sub);
    if (email === undefined) {
      throw new AppError('UNAUTHORIZED', 'Session user has no email address');
    }
    return { userId: claims.sub, email };
  }
}
