import {
  errorEnvelopeSchema,
  sellerProfileBodySchema,
  sellerProfileSchema,
} from '@justfishd/contracts';

import type { AppInstance } from '../app.js';
import { requireRole } from '../plugins/require-role.js';
import type { ProfileServicePort } from '../services/profile-service.js';

declare module 'fastify' {
  interface FastifyInstance {
    profileService: ProfileServicePort;
  }
}

// Seller profile (TB.4): seller-editable display fields only — ABN and legal
// name come from the founder-verified onboarding record and stay read-only.
export function sellerProfileRoutes(app: AppInstance): void {
  requireRole(app, 'seller');

  app.get(
    '/profile',
    {
      schema: {
        response: { 200: sellerProfileSchema, 404: errorEnvelopeSchema },
      },
    },
    (request) => app.profileService.getOwn(request.session.userId),
  );

  app.put(
    '/profile',
    {
      schema: {
        body: sellerProfileBodySchema,
        response: {
          200: sellerProfileSchema,
          400: errorEnvelopeSchema,
          404: errorEnvelopeSchema,
        },
      },
    },
    (request) => app.profileService.update(request.session.userId, request.body),
  );
}
