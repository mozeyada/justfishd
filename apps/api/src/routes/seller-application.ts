import {
  errorEnvelopeSchema,
  sellerApplicationBodySchema,
  sellerProfileSchema,
} from '@justfishd/contracts';
import type { Role } from '@justfishd/domain';

import type { AppInstance } from '../app.js';
import type { SessionIdentity } from '../ports/identity-provider.js';
import type {
  SellerApplicationActor,
  SellerApplicationServicePort,
} from '../services/seller-application-service.js';

declare module 'fastify' {
  interface FastifyInstance {
    sellerApplicationService: SellerApplicationServicePort;
  }
}

// Seller sign-up (A-08): reachable by any signed-in user — applicants start
// as buyers. Ownership is pinned inside the service (each call resolves the
// caller's own account in any status), so no role gate applies here; the
// auth plugin still denies anonymous callers. The role is resolved for the
// audit actor only.
export function sellerApplicationRoutes(app: AppInstance): void {
  app.addHook('onRequest', async (request) => {
    request.role = await app.roleResolver.resolve(request.session);
  });
  function actorOf(request: { session: SessionIdentity; role: Role }): SellerApplicationActor {
    return {
      userId: request.session.userId,
      email: request.session.email,
      role: request.role,
    };
  }

  app.post(
    '/application',
    {
      schema: {
        body: sellerApplicationBodySchema,
        response: {
          201: sellerProfileSchema,
          400: errorEnvelopeSchema,
          409: errorEnvelopeSchema,
        },
      },
    },
    async (request, reply) => {
      const application = await app.sellerApplicationService.create(
        actorOf(request),
        request.body,
        request.id,
        request.ip,
        request.routeOptions.url ?? request.url,
      );
      return reply.code(201).send(application);
    },
  );

  app.get(
    '/application',
    {
      schema: {
        response: { 200: sellerProfileSchema, 404: errorEnvelopeSchema },
      },
    },
    (request) => app.sellerApplicationService.get(actorOf(request)),
  );

  app.put(
    '/application',
    {
      schema: {
        body: sellerApplicationBodySchema,
        response: {
          200: sellerProfileSchema,
          400: errorEnvelopeSchema,
          404: errorEnvelopeSchema,
          409: errorEnvelopeSchema,
        },
      },
    },
    (request) =>
      app.sellerApplicationService.update(
        actorOf(request),
        request.body,
        request.id,
        request.ip,
        request.routeOptions.url ?? request.url,
      ),
  );

  app.post(
    '/application/submit',
    {
      schema: {
        response: {
          200: sellerProfileSchema,
          400: errorEnvelopeSchema,
          404: errorEnvelopeSchema,
        },
      },
    },
    (request) =>
      app.sellerApplicationService.submit(
        actorOf(request),
        request.id,
        request.ip,
        request.routeOptions.url ?? request.url,
      ),
  );
}
