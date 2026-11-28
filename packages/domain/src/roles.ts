export const ROLES = ['buyer', 'seller', 'founder'] as const;
export type Role = (typeof ROLES)[number];
