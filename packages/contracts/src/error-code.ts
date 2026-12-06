import { z } from 'zod';

export const ERROR_CODE_VALUES = [
  'VALIDATION_FAILED',
  'NOT_FOUND',
  'UNAUTHORIZED',
  'FORBIDDEN',
  'INVALID_SELLER_STATUS_TRANSITION',
  'INVALID_PICKUP_POINT_STATUS_TRANSITION',
  'PICKUP_POINT_LINK_EXISTS',
  'INVALID_LISTING_STATUS_TRANSITION',
  'SPECIES_EXISTS',
  'SELLER_POLICY_CONFLICT',
  'INVALID_PHOTO',
  'INVALID_DOCUMENT',
  'PUBLISH_BLOCKED',
  'RATE_LIMITED',
  'DB_UNAVAILABLE',
  'INTERNAL',
] as const;

export const errorCodeSchema = z.enum(ERROR_CODE_VALUES);

export type ErrorCode = (typeof ERROR_CODE_VALUES)[number];

export const ERROR_CODES = Object.fromEntries(ERROR_CODE_VALUES.map((code) => [code, code])) as {
  [K in ErrorCode]: K;
};
