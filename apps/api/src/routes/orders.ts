import {
  AppError,
  createOrderBodySchema,
  errorEnvelopeSchema,
  orderIdParamsSchema,
  orderListQuerySchema,
  orderListResponseSchema,
  orderSchema,
} from '@justfishd/contracts';
import type { Role } from '@justfishd/domain';

import type { AppInstance } from '../app.js';
import type { SessionIdentity } from '../ports/identity-provider.js';
import type { OrderActor, OrderServicePort } from '../services/order-service.js';

declare module 'fastify' {
  interface FastifyInstance {
    orderService: OrderServicePort;
  }
}

const IDEMPOTENCY_KEY_MAX = 200;

// T1: POST /v1/orders requires an Idempotency-Key so retries cannot double
// order; the service replays or 409s on mismatch (never browser input).
// Checkout (TC.3) reuses the same header contract.
export function idempotencyKeyOf(headers: Record<string, string | string[] | undefined>): string {
  const raw = headers['idempotency-key'];
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (value === undefined || value.trim() === '') {
    throw new AppError('IDEMPOTENCY_KEY_REQUIRED', 'Idempotency-Key header is required');
  }
  if (value.length > IDEMPOTENCY_KEY_MAX) {
    throw new AppError(
      'VALIDATION_FAILED',
      `Idempotency-Key must be at most ${IDEMPOTENCY_KEY_MAX} characters`,
    );
  }
  return value;
}

// Buyer orders: any signed-in user (buyer role by default; sellers may buy
// too). Ownership is pinned inside the service by the caller's auth subject,
// so no extra role gate applies; the auth plugin still denies anonymous
// callers. The role is resolved for the audit actor only.
export function orderRoutes(app: AppInstance): void {
  app.addHook('onRequest', async (request) => {
    request.role = await app.roleResolver.resolve(request.session);
  });
  function actorOf(request: { session: SessionIdentity; role: Role }): OrderActor {
    return {
      userId: request.session.userId,
      email: request.session.email,
      role: request.role,
    };
  }

  app.post(
    '/orders',
    {
      schema: {
        body: createOrderBodySchema,
        response: {
          201: orderSchema,
          400: errorEnvelopeSchema,
          404: errorEnvelopeSchema,
          409: errorEnvelopeSchema,
        },
      },
    },
    async (request, reply) => {
      const order = await app.orderService.create(
        actorOf(request),
        idempotencyKeyOf(request.headers),
        request.body,
        request.id,
        request.ip,
        request.routeOptions.url ?? request.url,
      );
      return reply.code(201).send(order);
    },
  );

  app.get(
    '/orders',
    {
      schema: {
        querystring: orderListQuerySchema,
        response: { 200: orderListResponseSchema, 400: errorEnvelopeSchema },
      },
    },
    (request) => app.orderService.list(actorOf(request), request.query),
  );

  app.get(
    '/orders/:orderId',
    {
      schema: {
        params: orderIdParamsSchema,
        response: { 200: orderSchema, 404: errorEnvelopeSchema },
      },
    },
    (request) => app.orderService.get(actorOf(request), request.params.orderId),
  );
}
