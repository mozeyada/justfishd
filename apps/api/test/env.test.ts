import { describe, expect, it } from 'vitest';

import { loadEnv } from '../src/env.js';

describe('loadEnv', () => {
  it('fails closed when DATABASE_URL is missing', () => {
    expect(() => loadEnv({})).toThrow(/Invalid environment configuration/);
    expect(() => loadEnv({})).toThrow(/DATABASE_URL/);
  });

  it('fails closed on an unknown LOG_LEVEL', () => {
    expect(() => loadEnv({ DATABASE_URL: 'postgres://x', LOG_LEVEL: 'loud' })).toThrow(
      /Invalid environment configuration/,
    );
  });

  it('fails closed on an unknown IDENTITY_PROVIDER', () => {
    expect(() => loadEnv({ DATABASE_URL: 'postgres://x', IDENTITY_PROVIDER: 'magic' })).toThrow(
      /Invalid environment configuration/,
    );
  });

  it('fails closed on an unimplemented STORAGE_PROVIDER', () => {
    expect(() => loadEnv({ DATABASE_URL: 'postgres://x', STORAGE_PROVIDER: 's3' })).toThrow(
      /Invalid environment configuration/,
    );
  });

  it('applies defaults', () => {
    const env = loadEnv({ DATABASE_URL: 'postgres://x' });
    expect(env.API_PORT).toBe(4000);
    expect(env.LOG_LEVEL).toBe('info');
    expect(env.NODE_ENV).toBe('development');
    expect(env.IDENTITY_PROVIDER).toBe('fake');
    expect(env.STORAGE_PROVIDER).toBeUndefined();
  });

  it('coerces a string port to a number', () => {
    const env = loadEnv({ DATABASE_URL: 'postgres://x', API_PORT: '4100' });
    expect(env.API_PORT).toBe(4100);
  });

  it('rejects a non-integer port', () => {
    expect(() => loadEnv({ DATABASE_URL: 'postgres://x', API_PORT: 'not-a-port' })).toThrow(
      /Invalid environment configuration/,
    );
  });
});
