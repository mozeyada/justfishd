import {
  errorEnvelopeSchema,
  pickupPointApproveBodySchema,
  pickupPointDeactivateBodySchema,
  pickupPointDetailSchema,
  pickupPointIdParamsSchema,
  pickupPointLinkBodySchema,
  pickupPointListQuerySchema,
  pickupPointListResponseSchema,
  pickupPointSummarySchema,
} from '@justfishd/contracts';
import type { Role } from '@justfishd/domain';

import type { AppInstance } from '../app.js';
import { requireRole } from '../plugins/require-role.js';
import type { SessionIdentity } from '../ports/identity-provider.js';
import type { AdminActor, PickupPointServicePort } from '../services/pickup-point-service.js';

declare module 'fastify' {
  interface FastifyInstance {
    pickupPointService: PickupPointServicePort;
  }
}

// Founder-only pickup point management (TB.3): list/detail of proposals,
// approval with recorded permission evidence (auto-links the proposer),
// deactivation, and linking further sellers to an approved point.
export function adminPickupPointRoutes(app: AppInstance): void {
  requireRole(app, 'founder');

  function actorOf(request: { session: SessionIdentity; role: Role }): AdminActor {
    return {
      userId: request.session.userId,
      email: request.session.email,
      role: request.role,
    };
  }

  app.get(
    '/pickup-points',
    {
      schema: {
        querystring: pickupPointListQuerySchema,
        response: { 200: pickupPointListResponseSchema, 400: errorEnvelopeSchema },
      },
    },
    async (request) => app.pickupPointService.adminList(request.query),
  );

  app.get(
    '/pickup-points/:pickupPointId',
    {
      schema: {
        params: pickupPointIdParamsSchema,
        response: {
          200: pickupPointDetailSchema,
          400: errorEnvelopeSchema,
          404: errorEnvelopeSchema,
        },
      },
    },
    async (request) => app.pickupPointService.adminGet(request.params.pickupPointId),
  );

  app.post(
    '/pickup-points/:pickupPointId/approve',
    {
      schema: {
        params: pickupPointIdParamsSchema,
        body: pickupPointApproveBodySchema,
        response: {
          200: pickupPointSummarySchema,
          400: errorEnvelopeSchema,
          404: errorEnvelopeSchema,
        },
      },
    },
    async (request) =>
      app.pickupPointService.approve(
        actorOf(request),
        request.params.pickupPointId,
        request.body.permissionEvidence,
        request.id,
        request.ip,
        request.routeOptions.url ?? request.url,
      ),
  );

  app.post(
    '/pickup-points/:pickupPointId/deactivate',
    {
      schema: {
        params: pickupPointIdParamsSchema,
        body: pickupPointDeactivateBodySchema.optional().nullable(),
        response: {
          200: pickupPointSummarySchema,
          400: errorEnvelopeSchema,
          404: errorEnvelopeSchema,
        },
      },
    },
    async (request) =>
      app.pickupPointService.deactivate(
        actorOf(request),
        request.params.pickupPointId,
        request.body?.reason,
        request.id,
        request.ip,
        request.routeOptions.url ?? request.url,
      ),
  );

  app.post(
    '/pickup-points/:pickupPointId/link',
    {
      schema: {
        params: pickupPointIdParamsSchema,
        body: pickupPointLinkBodySchema,
        response: {
          200: pickupPointDetailSchema,
          400: errorEnvelopeSchema,
          404: errorEnvelopeSchema,
          409: errorEnvelopeSchema,
        },
      },
    },
    async (request) =>
      app.pickupPointService.link(
        actorOf(request),
        request.params.pickupPointId,
        request.body.sellerAccountId,
        request.body.evidenceNote,
        request.id,
        request.ip,
        request.routeOptions.url ?? request.url,
      ),
  );
}
