import type { FastifyInstance } from 'fastify';

import { AppError } from '@justfishd/contracts';

import type { IdentityProviderPort, SessionIdentity } from '../ports/identity-provider.js';

declare module 'fastify' {
  interface FastifyRequest {
    session: SessionIdentity;
  }
}

export interface AuthOptions {
  identityProvider: IdentityProviderPort;
  publicPaths: readonly string[];
}

const BEARER_PATTERN = /^Bearer ([^\s]+)$/;

export function registerAuth(app: FastifyInstance, options: AuthOptions): void {
  // The hook is added to the root instance (not inside app.register) so that
  // Fastify encapsulation applies it to all routes, including plugin-registered ones.
  app.addHook('onRequest', async (request) => {
    const routePath = request.routeOptions.url;
    if (routePath !== undefined && options.publicPaths.includes(routePath)) {
      return;
    }

    const header = request.headers.authorization;
    const token = BEARER_PATTERN.exec(header ?? '')?.[1];
    if (token === undefined) {
      throw new AppError('UNAUTHORIZED', 'Missing or invalid bearer token');
    }

    request.session = await options.identityProvider.verifySession(token);
  });
}
