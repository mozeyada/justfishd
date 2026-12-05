import {
  AppError,
  errorEnvelopeSchema,
  listingBodySchema,
  listingCancelBodySchema,
  listingIdParamsSchema,
  listingSummarySchema,
  sellerListingListQuerySchema,
  sellerListingListResponseSchema,
} from '@justfishd/contracts';
import type { Role } from '@justfishd/domain';

import type { AppInstance } from '../app.js';
import type { SessionIdentity } from '../ports/identity-provider.js';
import type { ListingActor, ListingServicePort } from '../services/listing-service.js';

declare module 'fastify' {
  interface FastifyInstance {
    listingService: ListingServicePort;
  }
}

// Seller listing management (TB.4): draft create/edit, publish/close/cancel.
// Content edits are draft-only; the publish eligibility checks (approved
// seller, current documents, permitted species, linked approved pickup
// point) land in TB.5.
export function sellerListingRoutes(app: AppInstance): void {
  // Ownership gate, not an approval gate (audit A-01): a paused seller keeps
  // access to their own listings so they can still cancel or close them,
  // while publish stays blocked by the TB.5 eligibility check on seller
  // status. Founders and approved sellers pass via their resolved role;
  // anyone else must hold a linked seller account in any status.
  app.addHook('onRequest', async (request) => {
    const role = await app.roleResolver.resolve(request.session);
    request.role = role;
    if (role !== 'buyer') {
      return;
    }
    const sellerAccountId = await app.sellerAccountResolver.getSellerAccountIdByUserAnyStatus(
      request.session.userId,
    );
    if (sellerAccountId === undefined) {
      throw new AppError('FORBIDDEN', 'Requires a seller account');
    }
  });

  function actorOf(request: { session: SessionIdentity; role: Role }): ListingActor {
    return {
      userId: request.session.userId,
      email: request.session.email,
      role: request.role,
    };
  }

  app.post(
    '/listings',
    {
      schema: {
        body: listingBodySchema,
        response: {
          201: listingSummarySchema,
          400: errorEnvelopeSchema,
          404: errorEnvelopeSchema,
        },
      },
    },
    async (request, reply) => {
      const summary = await app.listingService.create(request.session.userId, request.body);
      return reply.code(201).send(summary);
    },
  );

  app.get(
    '/listings',
    {
      schema: {
        querystring: sellerListingListQuerySchema,
        response: {
          200: sellerListingListResponseSchema,
          400: errorEnvelopeSchema,
          404: errorEnvelopeSchema,
        },
      },
    },
    (request) => app.listingService.listOwn(request.session.userId, request.query),
  );

  app.put(
    '/listings/:listingId',
    {
      schema: {
        params: listingIdParamsSchema,
        body: listingBodySchema,
        response: {
          200: listingSummarySchema,
          400: errorEnvelopeSchema,
          404: errorEnvelopeSchema,
        },
      },
    },
    (request) =>
      app.listingService.update(request.session.userId, request.params.listingId, request.body),
  );

  app.post(
    '/listings/:listingId/publish',
    {
      schema: {
        params: listingIdParamsSchema,
        response: {
          200: listingSummarySchema,
          400: errorEnvelopeSchema,
          404: errorEnvelopeSchema,
        },
      },
    },
    (request) =>
      app.listingService.publish(
        actorOf(request),
        request.params.listingId,
        request.id,
        request.ip,
        request.routeOptions.url ?? request.url,
      ),
  );

  app.post(
    '/listings/:listingId/close',
    {
      schema: {
        params: listingIdParamsSchema,
        response: {
          200: listingSummarySchema,
          400: errorEnvelopeSchema,
          404: errorEnvelopeSchema,
        },
      },
    },
    (request) =>
      app.listingService.close(
        actorOf(request),
        request.params.listingId,
        request.id,
        request.ip,
        request.routeOptions.url ?? request.url,
      ),
  );

  app.post(
    '/listings/:listingId/cancel',
    {
      schema: {
        params: listingIdParamsSchema,
        body: listingCancelBodySchema,
        response: {
          200: listingSummarySchema,
          400: errorEnvelopeSchema,
          404: errorEnvelopeSchema,
        },
      },
    },
    (request) =>
      app.listingService.cancel(
        actorOf(request),
        request.params.listingId,
        request.body.reason,
        request.id,
        request.ip,
        request.routeOptions.url ?? request.url,
      ),
  );
}
