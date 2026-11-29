import { PHOTO_CACHE_MAX_AGE_SECONDS } from '@justfishd/domain';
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
// stock only, no auth.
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

  // V-PHOTO (D-07): 302 to a short-lived signed URL; the browser caches the
  // redirect briefly but re-validates because the URL itself expires.
  app.get(
    '/listings/:listingId/photo',
    {
      schema: {
        params: listingIdParamsSchema,
        response: {
          400: errorEnvelopeSchema,
          404: errorEnvelopeSchema,
        },
      },
    },
    async (request, reply) => {
      const url = await app.listingService.getPublicPhotoUrl(request.params.listingId);
      return reply
        .header('Cache-Control', `private, max-age=${PHOTO_CACHE_MAX_AGE_SECONDS}`)
        .redirect(url);
    },
  );
}
