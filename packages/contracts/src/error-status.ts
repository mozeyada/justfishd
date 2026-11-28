import type { ErrorCode } from './error-code.js';

export const ERROR_CODE_STATUS: Record<ErrorCode, number> = {
  VALIDATION_FAILED: 400,
  NOT_FOUND: 404,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  INVALID_SELLER_STATUS_TRANSITION: 400,
  DB_UNAVAILABLE: 503,
  INTERNAL: 500,
};
