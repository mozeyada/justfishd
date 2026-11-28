import { ERROR_CODE_STATUS } from './error-status.js';

import type { ErrorCode } from './error-code.js';

export interface AppErrorOptions {
  statusCode?: number;
  details?: unknown;
  cause?: unknown;
}

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly statusCode: number;
  readonly details?: unknown;

  constructor(code: ErrorCode, message: string, options: AppErrorOptions = {}) {
    super(message, { cause: options.cause });
    this.name = 'AppError';
    this.code = code;
    this.statusCode = options.statusCode ?? ERROR_CODE_STATUS[code];
    this.details = options.details;
  }
}
