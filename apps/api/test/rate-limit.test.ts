import sharp from 'sharp';
import { describe, expect, it } from 'vitest';

import { errorEnvelopeSchema } from '@justfishd/contracts';

import { FakeAuditWriter } from '../src/adapters/fake-audit-writer.js';
import { FakeStorageProvider } from '../src/adapters/fake-storage-provider.js';
import { buildApp } from '../src/app.js';
import type { Env } from '../src/env.js';

const env: Env = {
  DATABASE_URL: 'postgres://justfishd_app:justfishd_app@localhost:5432/justfishd',
  API_PORT: 4000,
  LOG_LEVEL: 'silent',
  NODE_ENV: 'test',
  IDENTITY_PROVIDER: 'fake',
  FOUNDER_ALLOWLIST: 'fake_user_zee',
};

const seller = { authorization: 'Bearer fake_seller_sam' };

const SELLER_ID = '11111111-1111-4111-8111-111111111111';

const samMembership = {
  isApprovedMember: (userId: string) => Promise.resolve(userId === 'fake_user_sam'),
  getSellerAccountIdByUser: (userId: string) =>
    Promise.resolve(userId === 'fake_user_sam' ? SELLER_ID : undefined),
  getSellerAccountIdByUserAnyStatus: (userId: string) =>
    Promise.resolve(userId === 'fake_user_sam' ? SELLER_ID : undefined),
};

async function buildRateLimitedApp(rateLimit?: { max?: number; timeWindow?: number }) {
  return buildApp(env, {
    sellerMembership: samMembership,
    sellerAccountResolver: samMembership,
    auditWriter: new FakeAuditWriter(),
    storageProvider: new FakeStorageProvider(),
    rateLimit,
  });
}

async function validJpeg(): Promise<Buffer> {
  // PHOTO_MIN_EDGE_PX (400) means test fixtures must be at least this tall.
  return sharp({ create: { width: 600, height: 400, channels: 3, background: '#336699' } })
    .jpeg()
    .toBuffer();
}

function pdf(bytes: number): Buffer {
  const header = Buffer.from('%PDF-1.4\n');
  return Buffer.concat([header, Buffer.alloc(Math.max(bytes - header.byteLength, 0), 9)]);
}

describe('rate limiting (A-11)', () => {
  it('applies the global limit to every route and answers with the typed envelope', async () => {
    const app = await buildRateLimitedApp({ max: 2, timeWindow: 60_000 });

    const first = await app.inject({ method: 'GET', url: '/healthz' });
    expect(first.statusCode).toBe(200);
    const second = await app.inject({ method: 'GET', url: '/healthz' });
    expect(second.statusCode).toBe(200);

    const third = await app.inject({ method: 'GET', url: '/healthz' });
    expect(third.statusCode).toBe(429);
    expect(third.headers['retry-after']).toBeDefined();
    expect(third.headers['x-ratelimit-remaining']).toBe('0');
    const body = errorEnvelopeSchema.parse(third.json());
    expect(body.code).toBe('RATE_LIMITED');
    expect(body.message).toContain('retry in');

    await app.close();
  });

  it('limits the photo upload route to 20 per minute per client', async () => {
    // The injected global max 2 proves the route's own config wins: the
    // global limit alone would already block the third request.
    const app = await buildRateLimitedApp({ max: 2, timeWindow: 60_000 });
    const jpeg = await validJpeg();

    for (let attempt = 0; attempt < 20; attempt += 1) {
      const res = await app.inject({
        method: 'POST',
        url: '/v1/seller/uploads/photos',
        headers: { ...seller, 'content-type': 'image/jpeg' },
        payload: jpeg,
      });
      expect(res.statusCode).toBe(201);
    }

    const over = await app.inject({
      method: 'POST',
      url: '/v1/seller/uploads/photos',
      headers: { ...seller, 'content-type': 'image/jpeg' },
      payload: jpeg,
    });
    expect(over.statusCode).toBe(429);
    expect(over.headers['retry-after']).toBeDefined();
    expect(errorEnvelopeSchema.parse(over.json()).code).toBe('RATE_LIMITED');

    await app.close();
  });

  it('limits the document upload route to 20 per minute per client', async () => {
    const app = await buildRateLimitedApp({ max: 2, timeWindow: 60_000 });
    const body = pdf(100);

    for (let attempt = 0; attempt < 20; attempt += 1) {
      const res = await app.inject({
        method: 'POST',
        url: '/v1/seller/uploads/documents',
        headers: { ...seller, 'content-type': 'application/pdf' },
        payload: body,
      });
      expect(res.statusCode).toBe(201);
    }

    const over = await app.inject({
      method: 'POST',
      url: '/v1/seller/uploads/documents',
      headers: { ...seller, 'content-type': 'application/pdf' },
      payload: body,
    });
    expect(over.statusCode).toBe(429);
    expect(errorEnvelopeSchema.parse(over.json()).code).toBe('RATE_LIMITED');

    await app.close();
  });

  it('leaves ordinary traffic alone under the production defaults', async () => {
    const app = await buildRateLimitedApp();

    for (let attempt = 0; attempt < 3; attempt += 1) {
      const res = await app.inject({ method: 'GET', url: '/healthz' });
      expect(res.statusCode).toBe(200);
    }

    await app.close();
  });
});
