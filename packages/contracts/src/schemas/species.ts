import { z } from 'zod';

// Species catalogue (TECH-DESIGN §5.1): common name, optional handling and
// cooking notes ≤280 chars each. The public list exposes active species only;
// founders manage rows (create/update) through the admin routes.
export const speciesSummarySchema = z.object({
  id: z.uuid(),
  name: z.string(),
  handlingNote: z.string().nullable(),
  cookingTip: z.string().nullable(),
});

export type SpeciesSummary = z.infer<typeof speciesSummarySchema>;

export const speciesListResponseSchema = z.object({
  species: z.array(speciesSummarySchema),
});

export type SpeciesListResponse = z.infer<typeof speciesListResponseSchema>;

// The symbol is the fishery symbol from the vessel's permitted-symbol list
// (TB.5 publish gate); founders record it here and on vessels (V-FISHER).
// It stays off the public summary — buyers do not need it.
export const speciesAdminSchema = speciesSummarySchema.extend({
  active: z.boolean(),
  symbol: z.string().min(1).max(8).nullable(),
});

export type SpeciesAdmin = z.infer<typeof speciesAdminSchema>;

export const speciesAdminListResponseSchema = z.object({
  species: z.array(speciesAdminSchema),
});

export type SpeciesAdminListResponse = z.infer<typeof speciesAdminListResponseSchema>;

export const speciesUpsertBodySchema = z
  .object({
    name: z.string().min(1).max(120),
    active: z.boolean(),
    handlingNote: z.string().max(280).nullable().default(null),
    cookingTip: z.string().max(280).nullable().default(null),
    symbol: z.string().min(1).max(8).nullable().default(null),
  })
  .strict();

export type SpeciesUpsertBody = z.infer<typeof speciesUpsertBodySchema>;

export const speciesIdParamsSchema = z.object({
  speciesId: z.uuid(),
});
