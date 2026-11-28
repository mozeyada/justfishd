import { z } from 'zod';

export const ERROR_CODE_VALUES = [
  'VALIDATION_FAILED',
  'NOT_FOUND',
  'UNAUTHORIZED',
  'FORBIDDEN',
  'INVALID_SELLER_STATUS_TRANSITION',
  'DB_UNAVAILABLE',
  'INTERNAL',
] as const;

export const errorCodeSchema = z.enum(ERROR_CODE_VALUES);

export type ErrorCode = (typeof ERROR_CODE_VALUES)[number];

export const ERROR_CODES = Object.fromEntries(ERROR_CODE_VALUES.map((code) => [code, code])) as {
  [K in ErrorCode]: K;
};
