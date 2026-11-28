import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { buildApp } from '../src/app.js';
import type { Env } from '../src/env.js';
import type { SessionIdentity } from '../src/ports/identity-provider.js';

const env: Env = {
  DATABASE_URL: 'postgres://justfishd_app:justfishd_app@localhost:5432/justfishd',
  API_PORT: 4000,
  LOG_LEVEL: 'silent',
  NODE_ENV: 'test',
  IDENTITY_PROVIDER: 'fake',
};

const probeResponseSchema = z.object({
  userId: z.string(),
  email: z.string(),
});

const ALICE: SessionIdentity = { userId: 'fake_user_alice', email: 'alice@example.com' };

type TestApp = Awaited<ReturnType<typeof buildApp>>;

function registerProbe(app: TestApp): void {
  app.get('/probe', { schema: { response: { 200: probeResponseSchema } } }, (request) => ({
    userId: request.session.userId,
    email: request.session.email,
  }));
}

describe('auth', () => {
  let app: TestApp;

  beforeEach(async () => {
    app = await buildApp(env);
    registerProbe(app);
  });

  afterEach(async () => {
    await app.close();
  });

  it('denies a protected route when the Authorization header is missing', async () => {
    const response = await app.inject({ method: 'GET', url: '/probe' });
    expect(response.statusCode).toBe(401);
    const body = response.json<{ code: string; message: string; requestId: string }>();
    expect(body.code).toBe('UNAUTHORIZED');
    expect(body.message).toBe('Missing or invalid bearer token');
    expect(body.requestId).toBeTypeOf('string');
  });

  it.each([
    ['Token fake_buyer_alice'],
    ['Bearer'],
    ['Bearer fake buyer'],
    ['bearer fake_buyer_alice'],
  ])('denies a protected route for a malformed Authorization header %j', async (header) => {
    const response = await app.inject({
      method: 'GET',
      url: '/probe',
      headers: { authorization: header },
    });
    expect(response.statusCode).toBe(401);
    expect(response.json<{ code: string }>().code).toBe('UNAUTHORIZED');
  });

  it('denies an unknown token', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/probe',
      headers: { authorization: 'Bearer fake_not_a_real_token' },
    });
    expect(response.statusCode).toBe(401);
    expect(response.json<{ code: string }>().code).toBe('UNAUTHORIZED');
  });

  it('passes a valid fake token and attaches the session to the request', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/probe',
      headers: { authorization: 'Bearer fake_buyer_alice' },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json<SessionIdentity>()).toEqual(ALICE);
  });

  it('allows a public route without a token', async () => {
    const response = await app.inject({ method: 'GET', url: '/healthz' });
    expect(response.statusCode).toBe(200);
    expect(response.json<{ status: string }>()).toEqual({ status: 'ok' });
  });

  it('denies an unknown route without a token (deny by default)', async () => {
    const response = await app.inject({ method: 'GET', url: '/nope' });
    expect(response.statusCode).toBe(401);
    expect(response.json<{ code: string }>().code).toBe('UNAUTHORIZED');
  });

  it('calls the identity provider with the raw bearer token', async () => {
    await app.close();
    const verifySession = vi.fn<(token: string) => Promise<SessionIdentity>>();
    verifySession.mockResolvedValue(ALICE);
    app = await buildApp(env, { identityProvider: { verifySession } });
    registerProbe(app);

    const response = await app.inject({
      method: 'GET',
      url: '/probe',
      headers: { authorization: 'Bearer some-opaque-token' },
    });
    expect(response.statusCode).toBe(200);
    expect(verifySession).toHaveBeenCalledExactlyOnceWith('some-opaque-token');
  });

  it('surfaces a provider failure as a 500', async () => {
    await app.close();
    app = await buildApp(env, {
      identityProvider: {
        verifySession: () => Promise.reject(new Error('provider failure')),
      },
    });
    registerProbe(app);

    const response = await app.inject({
      method: 'GET',
      url: '/probe',
      headers: { authorization: 'Bearer some-opaque-token' },
    });
    expect(response.statusCode).toBe(500);
    expect(response.json<{ code: string }>().code).toBe('INTERNAL');
  });

  it('fails closed in production with the fake identity provider', async () => {
    await app.close();
    await expect(buildApp({ ...env, NODE_ENV: 'production' })).rejects.toThrow(
      /IDENTITY_PROVIDER=fake is not allowed in production/,
    );
  });
});
