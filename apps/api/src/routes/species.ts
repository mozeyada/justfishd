import { speciesListResponseSchema } from '@justfishd/contracts';

import type { AppInstance } from '../app.js';
import type { SpeciesServicePort } from '../services/species-service.js';

declare module 'fastify' {
  interface FastifyInstance {
    speciesService: SpeciesServicePort;
  }
}

// Public species catalogue (TECH-DESIGN §6.2): active species only, no auth.
export function speciesRoutes(app: AppInstance): void {
  app.get('/species', { schema: { response: { 200: speciesListResponseSchema } } }, () =>
    app.speciesService.listActive(),
  );
}
