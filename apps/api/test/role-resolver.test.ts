import { describe, expect, it, vi } from 'vitest';

import { buildApp } from '../src/app.js';
import type { Env } from '../src/env.js';
import type { SessionIdentity } from '../src/ports/identity-provider.js';
import {
  parseFounderAllowlist,
  RoleResolver,
  type SellerMembershipRepositoryPort,
} from '../src/services/role-resolver.js';

const alice: SessionIdentity = { userId: 'fake_user_alice', email: 'alice@example.com' };
const sam: SessionIdentity = { userId: 'fake_user_sam', email: 'sam@example.com' };
const zee: SessionIdentity = { userId: 'fake_user_zee', email: 'zee@example.com' };

const noMembers: SellerMembershipRepositoryPort = {
  isApprovedMember: () => Promise.resolve(false),
};

function resolverWith(
  membership: SellerMembershipRepositoryPort,
  founders = parseFounderAllowlist(undefined),
): RoleResolver {
  return new RoleResolver(membership, founders);
}

describe('RoleResolver', () => {
  it('resolves founder by userId ahead of membership, without a lookup', async () => {
    const membership = {
      isApprovedMember: vi.fn<(userId: string) => Promise<boolean>>().mockResolvedValue(true),
    };
    const resolver = resolverWith(membership, parseFounderAllowlist('fake_user_zee'));

    await expect(resolver.resolve(zee)).resolves.toBe('founder');
    expect(membership.isApprovedMember).not.toHaveBeenCalled();
  });

  it('resolves founder by email case-insensitively', async () => {
    const resolver = resolverWith(noMembers, parseFounderAllowlist('ZEE@EXAMPLE.COM'));

    await expect(resolver.resolve(zee)).resolves.toBe('founder');
  });

  it('resolves seller from approved membership', async () => {
    const membership: SellerMembershipRepositoryPort = {
      isApprovedMember: () => Promise.resolve(true),
    };

    await expect(resolverWith(membership).resolve(sam)).resolves.toBe('seller');
  });

  it('defaults to buyer without membership or allow-list entry', async () => {
    await expect(resolverWith(noMembers).resolve(alice)).resolves.toBe('buyer');
  });

  it('propagates membership lookup failures', async () => {
    const failing: SellerMembershipRepositoryPort = {
      isApprovedMember: () => Promise.reject(new Error('db down')),
    };

    await expect(resolverWith(failing).resolve(alice)).rejects.toThrow('db down');
  });
});

describe('parseFounderAllowlist', () => {
  it('returns empty sets for an undefined list', () => {
    const list = parseFounderAllowlist(undefined);
    expect(list.userIds.size).toBe(0);
    expect(list.emails.size).toBe(0);
  });

  it('splits entries, trims whitespace and ignores empties', () => {
    const list = parseFounderAllowlist(' user_1 , , user_2 ,');
    expect([...list.userIds]).toEqual(['user_1', 'user_2']);
    expect(list.emails.size).toBe(0);
  });

  it('routes emails to the email set (lowercased) and the rest to userIds', () => {
    const list = parseFounderAllowlist('user_1, ZEE@Example.COM, user_2');
    expect([...list.userIds]).toEqual(['user_1', 'user_2']);
    expect([...list.emails]).toEqual(['zee@example.com']);
  });
});

describe('role resolver app wiring', () => {
  const env: Env = {
    DATABASE_URL: 'postgres://justfishd_app:justfishd_app@localhost:5432/justfishd',
    API_PORT: 4000,
    LOG_LEVEL: 'silent',
    NODE_ENV: 'test',
    IDENTITY_PROVIDER: 'fake',
    FOUNDER_ALLOWLIST: 'fake_user_zee',
  };

  it('decorates a resolver that resolves the dev identities', async () => {
    const samMembership: SellerMembershipRepositoryPort = {
      isApprovedMember: (userId) => Promise.resolve(userId === sam.userId),
    };
    const app = await buildApp(env, { sellerMembership: samMembership });

    await expect(app.roleResolver.resolve(zee)).resolves.toBe('founder');
    await expect(app.roleResolver.resolve(sam)).resolves.toBe('seller');
    await expect(app.roleResolver.resolve(alice)).resolves.toBe('buyer');

    await app.close();
  });
});
