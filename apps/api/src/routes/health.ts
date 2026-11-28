import type { FastifyInstance } from 'fastify';

import {
  errorEnvelopeSchema,
  healthResponseSchema,
  readyResponseSchema,
} from '@justfishd/contracts';

import type { HealthServicePort } from '../services/health-service.js';

declare module 'fastify' {
  interface FastifyInstance {
    healthService: HealthServicePort;
  }
}

export function healthRoutes(app: FastifyInstance): void {
  app.get(
    '/healthz',
    { schema: { response: { 200: healthResponseSchema }, tags: ['health'] } },
    () => {
      return { status: 'ok' as const };
    },
  );

  app.get(
    '/readyz',
    {
      schema: {
        response: {
          200: readyResponseSchema,
          503: errorEnvelopeSchema,
        },
        tags: ['health'],
      },
    },
    async (request, reply) => {
      const databaseReady = await app.healthService.isDatabaseReady();
      if (!databaseReady) {
        return reply.code(503).send({
          code: 'DB_UNAVAILABLE',
          message: 'Database is not ready',
          requestId: request.id,
        });
      }
      return { status: 'ok' as const, database: 'ok' as const };
    },
  );
}
