import { describe, expect, it } from 'vitest';

import { photoUploadResponseSchema } from '@justfishd/contracts';
import { PHOTO_MAX_BYTES } from '@justfishd/domain';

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

const buyer = { authorization: 'Bearer fake_buyer_alice' };
const seller = { authorization: 'Bearer fake_seller_sam' };

const samMembership = {
  isApprovedMember: (userId: string) => Promise.resolve(userId === 'fake_user_sam'),
  getSellerAccountIdByUser: (_userId: string) => Promise.resolve(undefined),
};

async function buildUploadsApp(): Promise<{
  app: Awaited<ReturnType<typeof buildApp>>;
  storage: FakeStorageProvider;
}> {
  const storage = new FakeStorageProvider();
  const app = await buildApp(env, {
    sellerMembership: samMembership,
    auditWriter: new FakeAuditWriter(),
    storageProvider: storage,
  });
  return { app, storage };
}

function jpeg(bytes: number): Buffer {
  return Buffer.alloc(bytes, 7);
}

describe('photo upload routes', () => {
  it('stores an approved seller photo and returns the upload response', async () => {
    const { app, storage } = await buildUploadsApp();

    const res = await app.inject({
      method: 'POST',
      url: '/v1/seller/uploads/photos',
      headers: { ...seller, 'content-type': 'image/jpeg' },
      payload: jpeg(2048),
    });

    expect(res.statusCode).toBe(201);
    const body = photoUploadResponseSchema.parse(res.json());
    expect(body.mime).toBe('image/jpeg');
    expect(body.sizeBytes).toBe(2048);
    expect(body.key).toMatch(/^listings\/[0-9a-f-]{36}\.jpg$/);
    expect(storage.objects.get(body.key)?.bytes).toEqual(new Uint8Array(2048).fill(7));

    await app.close();
  });

  it('rejects an unsupported photo type with INVALID_PHOTO', async () => {
    const { app, storage } = await buildUploadsApp();

    const res = await app.inject({
      method: 'POST',
      url: '/v1/seller/uploads/photos',
      headers: { ...seller, 'content-type': 'image/heic' },
      payload: jpeg(10),
    });

    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ code: 'INVALID_PHOTO' });
    expect(storage.objects.size).toBe(0);

    await app.close();
  });

  it('rejects a photo without a content type', async () => {
    const { app } = await buildUploadsApp();

    const res = await app.inject({
      method: 'POST',
      url: '/v1/seller/uploads/photos',
      headers: seller,
      payload: jpeg(10),
    });

    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ code: 'INVALID_PHOTO' });

    await app.close();
  });

  it('rejects bodies beyond the parser limit with a typed 413', async () => {
    const { app } = await buildUploadsApp();

    const res = await app.inject({
      method: 'POST',
      url: '/v1/seller/uploads/photos',
      headers: { ...seller, 'content-type': 'image/jpeg' },
      payload: jpeg(PHOTO_MAX_BYTES + 1024 + 1),
    });

    expect(res.statusCode).toBe(413);
    expect(res.json()).toMatchObject({ code: 'VALIDATION_FAILED' });

    await app.close();
  });

  it('denies buyers and anonymous callers', async () => {
    const { app } = await buildUploadsApp();

    const buyerAttempt = await app.inject({
      method: 'POST',
      url: '/v1/seller/uploads/photos',
      headers: { ...buyer, 'content-type': 'image/jpeg' },
      payload: jpeg(10),
    });
    expect(buyerAttempt.statusCode).toBe(403);
    expect(buyerAttempt.json()).toMatchObject({ code: 'FORBIDDEN' });

    const anonymous = await app.inject({
      method: 'POST',
      url: '/v1/seller/uploads/photos',
      headers: { 'content-type': 'image/jpeg' },
      payload: jpeg(10),
    });
    expect(anonymous.statusCode).toBe(401);

    await app.close();
  });
});
