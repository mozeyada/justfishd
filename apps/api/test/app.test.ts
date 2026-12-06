import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { buildApp } from '../src/app.js';
import type { Env } from '../src/env.js';
import type { HealthServicePort } from '../src/services/health-service.js';

const env: Env = {
  DATABASE_URL: 'postgres://justfishd_app:justfishd_app@localhost:5432/justfishd',
  API_PORT: 4000,
  LOG_LEVEL: 'silent',
  NODE_ENV: 'test',
  IDENTITY_PROVIDER: 'fake',
};

function healthServiceReturning(ready: boolean): HealthServicePort {
  return { isDatabaseReady: () => Promise.resolve(ready) };
}

describe('production storage guard', () => {
  it('refuses to build in production without an explicit storage choice', async () => {
    await expect(
      buildApp({
        ...env,
        NODE_ENV: 'production',
        IDENTITY_PROVIDER: 'clerk',
        CLERK_SECRET_KEY: 'sk_test_x',
        CLERK_AUTHORIZED_PARTIES: 'http://localhost:3000',
      }),
    ).rejects.toThrow(/STORAGE_PROVIDER must be set explicitly in production/);
  });

  it('boots in production when the operator explicitly opts into fake storage and the fake payment provider', async () => {
    const app = await buildApp({
      ...env,
      NODE_ENV: 'production',
      IDENTITY_PROVIDER: 'clerk',
      CLERK_SECRET_KEY: 'sk_test_x',
      CLERK_AUTHORIZED_PARTIES: 'http://localhost:3000',
      STORAGE_PROVIDER: 'fake',
      PAYMENT_PROVIDER: 'fake',
    });
    await app.close();
  });

  it('refuses to build in production without an explicit payment provider', async () => {
    await expect(
      buildApp({
        ...env,
        NODE_ENV: 'production',
        IDENTITY_PROVIDER: 'clerk',
        CLERK_SECRET_KEY: 'sk_test_x',
        CLERK_AUTHORIZED_PARTIES: 'http://localhost:3000',
        STORAGE_PROVIDER: 'fake',
      }),
    ).rejects.toThrow(/PAYMENT_PROVIDER must be set explicitly in production/);
  });

  it('refuses to build when the stripe provider is requested before Stage D', async () => {
    await expect(
      buildApp({
        ...env,
        PAYMENT_PROVIDER: 'stripe',
      }),
    ).rejects.toThrow('PAYMENT_PROVIDER=stripe is not available until Stage D');
  });
});

describe('api routes', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;

  beforeEach(async () => {
    app = await buildApp(env);
  });

  afterEach(async () => {
    await app.close();
  });

  it('GET /healthz returns 200 ok', async () => {
    const response = await app.inject({ method: 'GET', url: '/healthz' });
    expect(response.statusCode).toBe(200);
    expect(response.json<{ status: string }>()).toEqual({ status: 'ok' });
  });

  it('GET /readyz returns 503 DB_UNAVAILABLE when the database is not ready', async () => {
    app.healthService = healthServiceReturning(false);
    const response = await app.inject({ method: 'GET', url: '/readyz' });
    expect(response.statusCode).toBe(503);
    const body = response.json<{ code: string; message: string; requestId: string }>();
    expect(body.code).toBe('DB_UNAVAILABLE');
    expect(body.requestId).toBeTypeOf('string');
  });

  it('GET /readyz returns 200 when the database is ready', async () => {
    app.healthService = healthServiceReturning(true);
    const response = await app.inject({ method: 'GET', url: '/readyz' });
    expect(response.statusCode).toBe(200);
    expect(response.json<{ status: string; database: string }>()).toEqual({
      status: 'ok',
      database: 'ok',
    });
  });

  it('returns the NOT_FOUND envelope for unknown routes', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/nope',
      headers: { authorization: 'Bearer fake_buyer_alice' },
    });
    expect(response.statusCode).toBe(404);
    const body = response.json<{ code: string; message: string; requestId: string }>();
    expect(body.code).toBe('NOT_FOUND');
    expect(body.message).toBe('Route not found');
    expect(body.requestId).toBeTypeOf('string');
  });

  it('echoes a valid inbound request id in error envelopes', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/nope',
      headers: { authorization: 'Bearer fake_buyer_alice', 'x-request-id': 'test-request-123' },
    });
    const body = response.json<{ requestId: string }>();
    expect(body.requestId).toBe('test-request-123');
  });

  it('replaces an invalid inbound request id', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/nope',
      headers: { authorization: 'Bearer fake_buyer_alice', 'x-request-id': 'bad!!id' },
    });
    const body = response.json<{ requestId: string }>();
    expect(body.requestId).toMatch(/^[A-Za-z0-9-]{8,64}$/);
  });
});
