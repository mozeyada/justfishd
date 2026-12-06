import { z } from 'zod';

import { sellerPrimaryMethodSchema, sellerStatusSchema } from './admin-sellers.js';

// Seller-editable profile fields (TB.4). Legal name and ABN are founder-
// verified identity data and are never seller-editable; the D-LC cancellation
// policy is founder-set too (F-1, refined 2026-12-06: founders make policy
// changes through the audited admin endpoint — sellers see the policy
// read-only in this response).
export const sellerProfileBodySchema = z
  .object({
    displayName: z.string().min(1).max(120),
    tradingName: z.string().min(1).max(120).nullable(),
    boatName: z.string().min(1).max(120).nullable(),
    port: z.string().min(1).max(120).nullable(),
    primaryMethod: sellerPrimaryMethodSchema,
    bio: z.string().max(1000).nullable(),
  })
  .strict();

export type SellerProfileBody = z.infer<typeof sellerProfileBodySchema>;

// Response schema rebuilt from the body shape (not .extend()): Zod v4 .extend()
// would inherit the body's strict unknownKeys and make response serialization
// error on unknown keys instead of stripping them.
export const sellerProfileSchema = z.object({
  ...sellerProfileBodySchema.shape,
  // Read-only: the D-LC policy is founder-set (F-1).
  cancelCutoffHours: z.number().int().min(0).max(72),
  cancelPenaltyCents: z.number().int().min(0).max(5000),
  abn: z.string(),
  legalName: z.string(),
  status: sellerStatusSchema,
});

export type SellerProfile = z.infer<typeof sellerProfileSchema>;
