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

  it('fails closed on STORAGE_PROVIDER=s3 without the bucket variables', () => {
    expect(() => loadEnv({ DATABASE_URL: 'postgres://x', STORAGE_PROVIDER: 's3' })).toThrow(
      /Invalid environment configuration/,
    );
    expect(() => loadEnv({ DATABASE_URL: 'postgres://x', STORAGE_PROVIDER: 's3' })).toThrow(
      /BUCKET_ENDPOINT is required when STORAGE_PROVIDER=s3/,
    );
  });

  it('fails closed on an unknown STORAGE_PROVIDER', () => {
    expect(() => loadEnv({ DATABASE_URL: 'postgres://x', STORAGE_PROVIDER: 'magic' })).toThrow(
      /Invalid environment configuration/,
    );
  });

  it('parses STORAGE_PROVIDER=s3 with the five bucket variables', () => {
    const env = loadEnv({
      DATABASE_URL: 'postgres://x',
      STORAGE_PROVIDER: 's3',
      BUCKET_ENDPOINT: 'https://t3.storageapi.dev',
      BUCKET_REGION: 'auto',
      BUCKET_NAME: 'bucket',
      BUCKET_ACCESS_KEY_ID: 'key',
      BUCKET_SECRET_ACCESS_KEY: 'secret',
    });
    expect(env.STORAGE_PROVIDER).toBe('s3');
    expect(env.BUCKET_ENDPOINT).toBe('https://t3.storageapi.dev');
    expect(env.BUCKET_REGION).toBe('auto');
    expect(env.BUCKET_NAME).toBe('bucket');
    expect(env.BUCKET_ACCESS_KEY_ID).toBe('key');
    expect(env.BUCKET_SECRET_ACCESS_KEY).toBe('secret');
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
