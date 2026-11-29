import {
  errorEnvelopeSchema,
  speciesAdminListResponseSchema,
  speciesAdminSchema,
  speciesIdParamsSchema,
  speciesUpsertBodySchema,
} from '@justfishd/contracts';
import type { Role } from '@justfishd/domain';

import type { AppInstance } from '../app.js';
import { requireRole } from '../plugins/require-role.js';
import type { SessionIdentity } from '../ports/identity-provider.js';
import type { SpeciesAdminActor, SpeciesServicePort } from '../services/species-service.js';

declare module 'fastify' {
  interface FastifyInstance {
    speciesService: SpeciesServicePort;
  }
}

// Founder-only species management (TB.4 design completion — the locked route
// table lists only the public catalogue): list/create/update with audit.
export function adminSpeciesRoutes(app: AppInstance): void {
  requireRole(app, 'founder');

  function actorOf(request: { session: SessionIdentity; role: Role }): SpeciesAdminActor {
    return {
      userId: request.session.userId,
      email: request.session.email,
      role: request.role,
    };
  }

  app.get('/species', { schema: { response: { 200: speciesAdminListResponseSchema } } }, () =>
    app.speciesService.adminList(),
  );

  app.post(
    '/species',
    {
      schema: {
        body: speciesUpsertBodySchema,
        response: {
          201: speciesAdminSchema,
          400: errorEnvelopeSchema,
          409: errorEnvelopeSchema,
        },
      },
    },
    async (request, reply) => {
      const species = await app.speciesService.adminUpsert(
        actorOf(request),
        undefined,
        request.body,
        request.id,
        request.ip,
        request.routeOptions.url ?? request.url,
      );
      return reply.code(201).send(species);
    },
  );

  app.put(
    '/species/:speciesId',
    {
      schema: {
        params: speciesIdParamsSchema,
        body: speciesUpsertBodySchema,
        response: {
          200: speciesAdminSchema,
          400: errorEnvelopeSchema,
          404: errorEnvelopeSchema,
          409: errorEnvelopeSchema,
        },
      },
    },
    (request) =>
      app.speciesService.adminUpsert(
        actorOf(request),
        request.params.speciesId,
        request.body,
        request.id,
        request.ip,
        request.routeOptions.url ?? request.url,
      ),
  );
}
