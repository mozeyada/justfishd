import type { VerifyTokenOptions } from '@clerk/backend';
import { AppError } from '@justfishd/contracts';
import { describe, expect, it, vi } from 'vitest';

import { ClerkIdentityProvider } from '../src/adapters/clerk-identity-provider.js';
import { buildApp } from '../src/app.js';
import type { Env } from '../src/env.js';

const env: Env = {
  DATABASE_URL: 'postgres://justfishd_app:justfishd_app@localhost:5432/justfishd',
  API_PORT: 4000,
  LOG_LEVEL: 'silent',
  NODE_ENV: 'test',
  IDENTITY_PROVIDER: 'clerk',
  CLERK_SECRET_KEY: 'sk_test_secret',
  CLERK_AUTHORIZED_PARTIES: 'http://localhost:3000',
};

interface StubClaims {
  sub: string;
  email?: unknown;
}

function providerWith(overrides: {
  verify?: (token: string, options: VerifyTokenOptions) => Promise<StubClaims>;
  fetchUserEmail?: (userId: string) => Promise<string | undefined>;
}): ClerkIdentityProvider {
  return new ClerkIdentityProvider(
    { secretKey: 'sk_test_secret', authorizedParties: ['http://localhost:3000'] },
    overrides,
  );
}

describe('ClerkIdentityProvider', () => {
  it('returns the identity from the email claim when present', async () => {
    const provider = providerWith({
      verify: vi
        .fn<(token: string, options: VerifyTokenOptions) => Promise<StubClaims>>()
        .mockResolvedValue({
          sub: 'user_123',
          email: 'alice@example.com',
        }),
      fetchUserEmail: vi.fn<() => Promise<string | undefined>>(),
    });

    await expect(provider.verifySession('some-token')).resolves.toEqual({
      userId: 'user_123',
      email: 'alice@example.com',
    });
  });

  it('falls back to fetching the user email when the claim is missing', async () => {
    const provider = providerWith({
      verify: vi
        .fn<(token: string, options: VerifyTokenOptions) => Promise<StubClaims>>()
        .mockResolvedValue({
          sub: 'user_123',
        }),
      fetchUserEmail: vi
        .fn<(userId: string) => Promise<string | undefined>>()
        .mockResolvedValue('alice@example.com'),
    });

    await expect(provider.verifySession('some-token')).resolves.toEqual({
      userId: 'user_123',
      email: 'alice@example.com',
    });
  });

  it('rejects when verification fails', async () => {
    const provider = providerWith({
      verify: () => Promise.reject(new Error('jwt invalid')),
    });

    await expect(provider.verifySession('bad-token')).rejects.toMatchObject({
      name: 'AppError',
      code: 'UNAUTHORIZED',
    });
  });

  it('rejects when the session has no email anywhere', async () => {
    const provider = providerWith({
      verify: vi
        .fn<(token: string, options: VerifyTokenOptions) => Promise<StubClaims>>()
        .mockResolvedValue({
          sub: 'user_123',
        }),
      fetchUserEmail: vi
        .fn<(userId: string) => Promise<string | undefined>>()
        .mockResolvedValue(undefined),
    });

    await expect(provider.verifySession('some-token')).rejects.toMatchObject({
      name: 'AppError',
      code: 'UNAUTHORIZED',
    });
  });

  it('passes the token and verification options through', async () => {
    const verify = vi
      .fn<(token: string, options: VerifyTokenOptions) => Promise<StubClaims>>()
      .mockResolvedValue({ sub: 'user_123', email: 'alice@example.com' });
    const provider = providerWith({ verify });

    await provider.verifySession('the-token');

    expect(verify).toHaveBeenCalledExactlyOnceWith('the-token', {
      secretKey: 'sk_test_secret',
      authorizedParties: ['http://localhost:3000'],
    });
  });

  it('preserves the AppError type on rejection', async () => {
    const provider = providerWith({
      verify: () => Promise.reject(new AppError('UNAUTHORIZED', 'already mapped')),
    });
    await expect(provider.verifySession('token')).rejects.toBeInstanceOf(AppError);
  });
});

describe('clerk provider wiring', () => {
  it('fails closed when CLERK_SECRET_KEY is missing', async () => {
    await expect(buildApp({ ...env, CLERK_SECRET_KEY: undefined })).rejects.toThrow(
      /CLERK_SECRET_KEY is required when IDENTITY_PROVIDER=clerk/,
    );
  });

  it('fails closed when CLERK_AUTHORIZED_PARTIES is missing', async () => {
    await expect(buildApp({ ...env, CLERK_AUTHORIZED_PARTIES: undefined })).rejects.toThrow(
      /CLERK_AUTHORIZED_PARTIES is required when IDENTITY_PROVIDER=clerk/,
    );
  });
});
