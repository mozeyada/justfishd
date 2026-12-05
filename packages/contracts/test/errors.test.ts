import { describe, expect, it } from 'vitest';

import { AppError, ERROR_CODE_STATUS, ERROR_CODE_VALUES } from '../src/index.js';
import type { ErrorCode } from '../src/index.js';

describe('AppError', () => {
  it.each(ERROR_CODE_VALUES.map((code): [ErrorCode] => [code]))(
    'uses the default status for %s',
    (code) => {
      const error = new AppError(code, 'something went wrong');
      expect(error.code).toBe(code);
      expect(error.statusCode).toBe(ERROR_CODE_STATUS[code]);
      expect(error.name).toBe('AppError');
      expect(error).toBeInstanceOf(Error);
    },
  );

  it('allows overriding the status code', () => {
    const error = new AppError('NOT_FOUND', 'gone', { statusCode: 410 });
    expect(error.statusCode).toBe(410);
  });

  it('maps RATE_LIMITED to 429 (A-11)', () => {
    expect(ERROR_CODE_STATUS.RATE_LIMITED).toBe(429);
  });

  it('preserves details', () => {
    const details = { field: 'quantity', issue: 'negative' };
    const error = new AppError('VALIDATION_FAILED', 'bad input', { details });
    expect(error.details).toEqual(details);
  });

  it('exposes the message', () => {
    const error = new AppError('INTERNAL', 'boom');
    expect(error.message).toBe('boom');
  });

  it('passes through a cause', () => {
    const cause = new Error('connection refused');
    const error = new AppError('DB_UNAVAILABLE', 'db down', { cause });
    expect(error.cause).toBe(cause);
  });

  it('defaults to no details and no cause', () => {
    const error = new AppError('INTERNAL', 'boom');
    expect(error.details).toBeUndefined();
    expect(error.cause).toBeUndefined();
  });
});
