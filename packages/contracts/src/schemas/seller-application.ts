import { z } from 'zod';

import { sellerProfileBodySchema } from './seller-profile.js';
import type { SellerProfile } from './seller-profile.js';

// Seller application (A-08): the sign-up record a buyer submits to become a
// seller. ABN and legal name are seller-supplied here and founder-verified at
// review; once approved they become read-only through the profile route
// (TB.4). The response reuses the profile shape — the application is the
// seller account at any status, including the founder-set D-LC policy read
// back with its platform defaults.
export const sellerApplicationBodySchema = z
  .object({
    abn: z.string().regex(/^\d{11}$/, 'ABN must be exactly 11 digits'),
    legalName: z.string().min(1).max(120),
    ...sellerProfileBodySchema.shape,
  })
  .strict();

export type SellerApplicationBody = z.infer<typeof sellerApplicationBodySchema>;

export type SellerApplication = SellerProfile;
