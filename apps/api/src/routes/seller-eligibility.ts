import { errorEnvelopeSchema, sellerEligibilityResponseSchema } from '@justfishd/contracts';

import type { AppInstance } from '../app.js';
import { requireRole } from '../plugins/require-role.js';
import type { SellerEligibilityServicePort } from '../services/seller-eligibility-service.js';

declare module 'fastify' {
  interface FastifyInstance {
    eligibilityService: SellerEligibilityServicePort;
  }
}

// Seller publish-readiness surface (TB.5): account approval, per-document
// expiry classification (30-day alert window) and publish blockers. The
// listing-level checks (species symbol, pickup point) surface on the
// publish attempt itself.
export function sellerEligibilityRoutes(app: AppInstance): void {
  requireRole(app, 'seller');

  app.get(
    '/eligibility',
    {
      schema: {
        response: {
          200: sellerEligibilityResponseSchema,
          401: errorEnvelopeSchema,
          403: errorEnvelopeSchema,
        },
      },
    },
    async (request) => {
      return app.eligibilityService.get({ userId: request.session.userId });
    },
  );
}
