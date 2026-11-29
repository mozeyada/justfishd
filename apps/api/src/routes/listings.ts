import {
  errorEnvelopeSchema,
  listingIdParamsSchema,
  publicListingDetailSchema,
  publicListingListQuerySchema,
  publicListingListResponseSchema,
} from '@justfishd/contracts';

import type { AppInstance } from '../app.js';
import type { ListingServicePort } from '../services/listing-service.js';

declare module 'fastify' {
  interface FastifyInstance {
    listingService: ListingServicePort;
  }
}

// Public catalogue (TECH-DESIGN §6.2): published listings with remaining
// stock only, no auth. Photos are served separately (TB.7).
export function listingRoutes(app: AppInstance): void {
  app.get(
    '/listings',
    {
      schema: {
        querystring: publicListingListQuerySchema,
        response: {
          200: publicListingListResponseSchema,
          400: errorEnvelopeSchema,
        },
      },
    },
    (request) =>
      app.listingService.listPublic({ cursor: request.query.cursor, limit: request.query.limit }),
  );

  app.get(
    '/listings/:listingId',
    {
      schema: {
        params: listingIdParamsSchema,
        response: {
          200: publicListingDetailSchema,
          400: errorEnvelopeSchema,
          404: errorEnvelopeSchema,
        },
      },
    },
    (request) => app.listingService.getPublic(request.params.listingId),
  );
}
