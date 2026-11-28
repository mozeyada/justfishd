import { describe, expect, it } from 'vitest';

import {
  errorCodeSchema,
  errorEnvelopeSchema,
  healthResponseSchema,
  readyResponseSchema,
} from '../src/index.js';

const validEnvelope = {
  code: 'NOT_FOUND',
  message: 'Route not found',
  requestId: 'abc-123',
};

describe('errorCodeSchema', () => {
  it('accepts every registered error code', () => {
    for (const code of errorCodeSchema.options) {
      expect(errorCodeSchema.safeParse(code).success).toBe(true);
    }
  });

  it('rejects unknown codes', () => {
    expect(errorCodeSchema.safeParse('NOPE').success).toBe(false);
  });
});

describe('errorEnvelopeSchema', () => {
  it('accepts a valid envelope', () => {
    expect(errorEnvelopeSchema.safeParse(validEnvelope).success).toBe(true);
  });

  it('accepts optional details of any shape', () => {
    expect(
      errorEnvelopeSchema.safeParse({ ...validEnvelope, details: { a: 1, b: 'two' } }).success,
    ).toBe(true);
  });

  it.each([
    [{ ...validEnvelope, code: 'NOPE' }],
    [{ ...validEnvelope, message: '' }],
    [{ ...validEnvelope, requestId: '' }],
    [{ ...validEnvelope, requestId: 42 }],
    [{ code: 'NOT_FOUND', message: 'x' }],
  ])('rejects an invalid envelope: %j', (candidate) => {
    expect(errorEnvelopeSchema.safeParse(candidate).success).toBe(false);
  });

  it('parses code into the stable ErrorCode union', () => {
    const parsed = errorEnvelopeSchema.parse(validEnvelope);
    expect(parsed.code).toBe('NOT_FOUND');
  });
});

describe('healthResponseSchema', () => {
  it('accepts status ok', () => {
    expect(healthResponseSchema.safeParse({ status: 'ok' }).success).toBe(true);
  });

  it('rejects other status values', () => {
    expect(healthResponseSchema.safeParse({ status: 'down' }).success).toBe(false);
  });
});

describe('readyResponseSchema', () => {
  it('accepts status and database ok', () => {
    expect(readyResponseSchema.safeParse({ status: 'ok', database: 'ok' }).success).toBe(true);
  });

  it('rejects a missing database field', () => {
    expect(readyResponseSchema.safeParse({ status: 'ok' }).success).toBe(false);
  });

  it('rejects a non-ok database value', () => {
    expect(readyResponseSchema.safeParse({ status: 'ok', database: 'down' }).success).toBe(false);
  });
});
