import { z } from 'zod';

import {
  checkoutResponseSchema,
  errorEnvelopeSchema,
  orderIdParamsSchema,
  payOrderBodySchema,
} from '@justfishd/contracts';
import type { Role } from '@justfishd/domain';

import type { AppInstance } from '../app.js';
import type { SessionIdentity } from '../ports/identity-provider.js';
import type { PaymentActor, PaymentServicePort } from '../services/payment-service.js';
import { idempotencyKeyOf } from './orders.js';

declare module 'fastify' {
  interface FastifyInstance {
    paymentService: PaymentServicePort;
  }
}

// Buyer checkout (TC.3): POST /orders/:orderId/checkout creates (or replays)
// the payment intent for the buyer's own payment_pending order; POST
// /orders/:orderId/pay drives the Stage-C fake settlement. Only the
// provider-shaped event that simulation emits can settle anything — the
// client can never mark an order paid.
export function paymentRoutes(app: AppInstance): void {
  app.addHook('onRequest', async (request) => {
    request.role = await app.roleResolver.resolve(request.session);
  });
  function actorOf(request: { session: SessionIdentity; role: Role }): PaymentActor {
    return {
      userId: request.session.userId,
      email: request.session.email,
      role: request.role,
    };
  }

  app.post(
    '/orders/:orderId/checkout',
    {
      schema: {
        params: orderIdParamsSchema,
        response: {
          200: checkoutResponseSchema,
          400: errorEnvelopeSchema,
          404: errorEnvelopeSchema,
          409: errorEnvelopeSchema,
        },
      },
    },
    async (request, reply) => {
      const checkout = await app.paymentService.checkout(
        actorOf(request),
        request.params.orderId,
        idempotencyKeyOf(request.headers),
      );
      return reply.code(200).send(checkout);
    },
  );

  app.post(
    '/orders/:orderId/pay',
    {
      schema: {
        params: orderIdParamsSchema,
        body: payOrderBodySchema,
        response: {
          204: z.null(),
          400: errorEnvelopeSchema,
          404: errorEnvelopeSchema,
          409: errorEnvelopeSchema,
        },
      },
    },
    async (request, reply) => {
      await app.paymentService.pay(actorOf(request), request.params.orderId, request.body.outcome);
      return reply.code(204).send(null);
    },
  );
}
