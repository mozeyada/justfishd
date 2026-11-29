import { pickupPointPublicListResponseSchema } from '@justfishd/contracts';

import type { AppInstance } from '../app.js';
import type { PickupPointServicePort } from '../services/pickup-point-service.js';

declare module 'fastify' {
  interface FastifyInstance {
    pickupPointService: PickupPointServicePort;
  }
}

// Public catalogue (TECH-DESIGN §6.2): approved pickup points only, no auth.
export function pickupPointRoutes(app: AppInstance): void {
  app.get(
    '/pickup-points',
    { schema: { response: { 200: pickupPointPublicListResponseSchema } } },
    () => app.pickupPointService.listPublicPoints(),
  );
}
