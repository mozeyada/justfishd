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
        CORS_ALLOWED_ORIGINS: 'http://localhost:3000',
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
      CORS_ALLOWED_ORIGINS: 'http://localhost:3000',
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
        CORS_ALLOWED_ORIGINS: 'http://localhost:3000',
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

  it('refuses to build in production without an explicit CORS origin allow-list', async () => {
    await expect(
      buildApp({
        ...env,
        NODE_ENV: 'production',
        IDENTITY_PROVIDER: 'clerk',
        CLERK_SECRET_KEY: 'sk_test_x',
        CLERK_AUTHORIZED_PARTIES: 'http://localhost:3000',
        STORAGE_PROVIDER: 'fake',
        PAYMENT_PROVIDER: 'fake',
      }),
    ).rejects.toThrow(/CORS_ALLOWED_ORIGINS must be set explicitly in production/);
  });
});

describe('cors', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;

  beforeEach(async () => {
    app = await buildApp({
      ...env,
      CORS_ALLOWED_ORIGINS: 'http://localhost:3000, https://justfishd.example',
    });
  });

  afterEach(async () => {
    await app.close();
  });

  it('echoes an allowed origin on a simple request', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/healthz',
      headers: { origin: 'http://localhost:3000' },
    });
    expect(response.statusCode).toBe(200);
    expect(response.headers['access-control-allow-origin']).toBe('http://localhost:3000');
  });

  it('omits the allow-origin header for a disallowed origin', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/healthz',
      headers: { origin: 'https://evil.example' },
    });
    expect(response.statusCode).toBe(200);
    expect(response.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('omits the allow-origin header when no Origin header is present (non-browser callers)', async () => {
    const response = await app.inject({ method: 'GET', url: '/healthz' });
    expect(response.statusCode).toBe(200);
    expect(response.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('answers preflight from an allowed origin without running auth', async () => {
    const response = await app.inject({
      method: 'OPTIONS',
      url: '/v1/orders',
      headers: {
        origin: 'http://localhost:3000',
        'access-control-request-method': 'POST',
        'access-control-request-headers': 'content-type,authorization,idempotency-key',
      },
    });
    expect(response.statusCode).toBe(204);
    expect(response.headers['access-control-allow-origin']).toBe('http://localhost:3000');
    expect(response.headers['access-control-allow-methods']).toBe('GET,HEAD,POST');
    expect(response.headers['access-control-allow-headers']).toBe(
      'content-type, authorization, idempotency-key, x-request-id',
    );
  });

  it('denies preflight from a disallowed origin without any allow-origin header', async () => {
    // The origin callback resolves to false, so the CORS hook passes the
    // request on and auth denies it; the browser blocks on the missing
    // Access-Control-Allow-Origin header either way.
    const response = await app.inject({
      method: 'OPTIONS',
      url: '/v1/orders',
      headers: {
        origin: 'https://evil.example',
        'access-control-request-method': 'POST',
      },
    });
    expect(response.statusCode).toBe(401);
    expect(response.headers['access-control-allow-origin']).toBeUndefined();
    const body = response.json<{ code: string }>();
    expect(body.code).toBe('UNAUTHORIZED');
  });

  it('still denies unauthenticated browser requests to protected routes', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/v1/orders',
      headers: { origin: 'http://localhost:3000' },
      payload: { listingId: '00000000-0000-4000-8000-000000000000', grams: 100 },
    });
    expect(response.statusCode).toBe(401);
    const body = response.json<{ code: string }>();
    expect(body.code).toBe('UNAUTHORIZED');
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
