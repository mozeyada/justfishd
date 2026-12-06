import {
  errorEnvelopeSchema,
  sellerCancellationPolicyBodySchema,
  sellerDetailSchema,
  sellerDocumentViewParamsSchema,
  sellerIdParamsSchema,
  sellerListQuerySchema,
  sellerListResponseSchema,
  sellerPauseBodySchema,
  sellerRejectBodySchema,
  sellerSummarySchema,
} from '@justfishd/contracts';
import type { Role } from '@justfishd/domain';

import type { AppInstance } from '../app.js';
import { requireRole } from '../plugins/require-role.js';
import type { SessionIdentity } from '../ports/identity-provider.js';
import type { AdminActor, SellerAdminServicePort } from '../services/seller-admin-service.js';

declare module 'fastify' {
  interface FastifyInstance {
    sellerAdminService: SellerAdminServicePort;
  }
}

// Founder-only seller review (TB.2): list/detail and the four approved
// status transitions from the domain transition map. Every call is
// audited by the service through the app's real Postgres audit writer.
export function adminSellerRoutes(app: AppInstance): void {
  requireRole(app, 'founder');

  function actorOf(request: { session: SessionIdentity; role: Role }): AdminActor {
    return {
      userId: request.session.userId,
      email: request.session.email,
      role: request.role,
    };
  }

  app.get(
    '/sellers',
    {
      schema: {
        querystring: sellerListQuerySchema,
        response: { 200: sellerListResponseSchema, 400: errorEnvelopeSchema },
      },
    },
    async (request) => app.sellerAdminService.listSellers(request.query),
  );

  app.get(
    '/sellers/:sellerId',
    {
      schema: {
        params: sellerIdParamsSchema,
        response: { 200: sellerDetailSchema, 400: errorEnvelopeSchema, 404: errorEnvelopeSchema },
      },
    },
    async (request) => app.sellerAdminService.getSeller(request.params.sellerId),
  );

  app.post(
    '/sellers/:sellerId/approve',
    {
      schema: {
        params: sellerIdParamsSchema,
        response: { 200: sellerSummarySchema, 400: errorEnvelopeSchema, 404: errorEnvelopeSchema },
      },
    },
    async (request) =>
      app.sellerAdminService.approve(
        actorOf(request),
        request.params.sellerId,
        request.id,
        request.ip,
        request.routeOptions.url ?? request.url,
      ),
  );

  app.post(
    '/sellers/:sellerId/reject',
    {
      schema: {
        params: sellerIdParamsSchema,
        body: sellerRejectBodySchema,
        response: { 200: sellerSummarySchema, 400: errorEnvelopeSchema, 404: errorEnvelopeSchema },
      },
    },
    async (request) =>
      app.sellerAdminService.reject(
        actorOf(request),
        request.params.sellerId,
        request.body.reason,
        request.id,
        request.ip,
        request.routeOptions.url ?? request.url,
      ),
  );

  app.post(
    '/sellers/:sellerId/pause',
    {
      schema: {
        params: sellerIdParamsSchema,
        body: sellerPauseBodySchema.optional().nullable(),
        response: { 200: sellerSummarySchema, 400: errorEnvelopeSchema, 404: errorEnvelopeSchema },
      },
    },
    async (request) =>
      app.sellerAdminService.pause(
        actorOf(request),
        request.params.sellerId,
        request.body?.reason,
        request.id,
        request.ip,
        request.routeOptions.url ?? request.url,
      ),
  );

  app.post(
    '/sellers/:sellerId/resume',
    {
      schema: {
        params: sellerIdParamsSchema,
        response: { 200: sellerSummarySchema, 400: errorEnvelopeSchema, 404: errorEnvelopeSchema },
      },
    },
    async (request) =>
      app.sellerAdminService.resume(
        actorOf(request),
        request.params.sellerId,
        request.id,
        request.ip,
        request.routeOptions.url ?? request.url,
      ),
  );

  // Founder-only D-LC policy override (F-1); audited, future orders only.
  app.post(
    '/sellers/:sellerId/cancellation-policy',
    {
      schema: {
        params: sellerIdParamsSchema,
        body: sellerCancellationPolicyBodySchema,
        response: {
          200: sellerSummarySchema,
          400: errorEnvelopeSchema,
          404: errorEnvelopeSchema,
          409: errorEnvelopeSchema,
        },
      },
    },
    async (request) =>
      app.sellerAdminService.updateCancellationPolicy(
        actorOf(request),
        request.params.sellerId,
        request.body,
        request.id,
        request.ip,
        request.routeOptions.url ?? request.url,
      ),
  );

  // Founder document review (audit Medium 2b): 302 to a five-minute signed
  // URL. no-store because the signed URL itself must never be cached — the
  // underlying object is private.
  app.get(
    '/sellers/:sellerId/documents/:documentId/view',
    {
      schema: {
        params: sellerDocumentViewParamsSchema,
        response: { 400: errorEnvelopeSchema, 404: errorEnvelopeSchema },
      },
    },
    async (request, reply) => {
      const url = await app.sellerAdminService.getDocumentViewUrl(
        actorOf(request),
        request.params.sellerId,
        request.params.documentId,
        request.id,
        request.ip,
        request.routeOptions.url ?? request.url,
      );
      return reply.header('Cache-Control', 'no-store').redirect(url, 302);
    },
  );
}
