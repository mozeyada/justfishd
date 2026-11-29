import {
  errorEnvelopeSchema,
  sellerPickupPointListResponseSchema,
  sellerPickupPointProposalBodySchema,
  sellerPickupPointSchema,
} from '@justfishd/contracts';

import type { AppInstance } from '../app.js';
import { requireRole } from '../plugins/require-role.js';

// Approved-seller pickup point proposals and linked-point view (TB.3).
export function sellerPickupPointRoutes(app: AppInstance): void {
  requireRole(app, 'seller');

  app.post(
    '/pickup-points',
    {
      schema: {
        body: sellerPickupPointProposalBodySchema,
        response: {
          201: sellerPickupPointSchema,
          400: errorEnvelopeSchema,
          404: errorEnvelopeSchema,
        },
      },
    },
    async (request, reply) => {
      const point = await app.pickupPointService.propose(request.session.userId, request.body);
      return reply.code(201).send(point);
    },
  );

  app.get(
    '/pickup-points',
    {
      schema: {
        response: { 200: sellerPickupPointListResponseSchema, 404: errorEnvelopeSchema },
      },
    },
    (request) => app.pickupPointService.listOwn(request.session.userId),
  );
}
