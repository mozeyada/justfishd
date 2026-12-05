import sharp from 'sharp';
import { describe, expect, it } from 'vitest';

import { photoUploadResponseSchema } from '@justfishd/contracts';
import { PHOTO_MAX_BYTES, PHOTO_RESIZE_MAX_EDGE_PX } from '@justfishd/domain';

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
const founder = { authorization: 'Bearer fake_founder_zee' };

const SELLER_ID = '11111111-1111-4111-8111-111111111111';

const samMembership = {
  isApprovedMember: (userId: string) => Promise.resolve(userId === 'fake_user_sam'),
  getSellerAccountIdByUser: (userId: string) =>
    Promise.resolve(userId === 'fake_user_sam' ? SELLER_ID : undefined),
  getSellerAccountIdByUserAnyStatus: (userId: string) =>
    Promise.resolve(userId === 'fake_user_sam' ? SELLER_ID : undefined),
};

async function buildUploadsApp(): Promise<{
  app: Awaited<ReturnType<typeof buildApp>>;
  storage: FakeStorageProvider;
}> {
  const storage = new FakeStorageProvider();
  const app = await buildApp(env, {
    sellerMembership: samMembership,
    sellerAccountResolver: samMembership,
    auditWriter: new FakeAuditWriter(),
    storageProvider: storage,
  });
  return { app, storage };
}

function garbage(bytes: number): Buffer {
  return Buffer.alloc(bytes, 7);
}

async function validJpeg(width: number, height: number): Promise<Buffer> {
  return sharp({ create: { width, height, channels: 3, background: '#336699' } })
    .jpeg()
    .toBuffer();
}

describe('photo upload routes', () => {
  it('stores an approved seller photo as a processed JPEG and returns the upload response', async () => {
    const { app, storage } = await buildUploadsApp();

    const res = await app.inject({
      method: 'POST',
      url: '/v1/seller/uploads/photos',
      headers: { ...seller, 'content-type': 'image/jpeg' },
      payload: await validJpeg(1200, 800),
    });

    expect(res.statusCode).toBe(201);
    const body = photoUploadResponseSchema.parse(res.json());
    expect(body.mime).toBe('image/jpeg');
    expect(body.key).toMatch(/^listings\/[0-9a-f-]{36}\.jpg$/);

    const stored = storage.objects.get(body.key);
    expect(stored).toBeDefined();
    expect(stored?.mime).toBe('image/jpeg');
    expect(stored?.bytes.byteLength).toBe(body.sizeBytes);
    if (stored === undefined) {
      throw new Error('expected a stored object');
    }
    const metadata = await sharp(Buffer.from(stored.bytes)).metadata();
    expect(metadata.format).toBe('jpeg');
    expect(metadata.width).toBe(1200);

    await app.close();
  });

  it('resizes a photo beyond the 1600 px cap before storing it', async () => {
    const { app, storage } = await buildUploadsApp();

    const res = await app.inject({
      method: 'POST',
      url: '/v1/seller/uploads/photos',
      headers: { ...seller, 'content-type': 'image/jpeg' },
      payload: await validJpeg(3000, 2000),
    });

    expect(res.statusCode).toBe(201);
    const body = photoUploadResponseSchema.parse(res.json());
    const stored = storage.objects.get(body.key);
    if (stored === undefined) {
      throw new Error('expected a stored object');
    }
    const metadata = await sharp(Buffer.from(stored.bytes)).metadata();
    expect(metadata.width).toBe(PHOTO_RESIZE_MAX_EDGE_PX);
    expect(metadata.height).toBe(1067);

    await app.close();
  });

  it('rejects undecodable photo bytes with INVALID_PHOTO', async () => {
    const { app, storage } = await buildUploadsApp();

    const res = await app.inject({
      method: 'POST',
      url: '/v1/seller/uploads/photos',
      headers: { ...seller, 'content-type': 'image/jpeg' },
      payload: garbage(100),
    });

    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ code: 'INVALID_PHOTO' });
    expect(storage.objects.size).toBe(0);

    await app.close();
  });

  it('rejects a photo below the 400 px minimum with INVALID_PHOTO', async () => {
    const { app, storage } = await buildUploadsApp();

    const res = await app.inject({
      method: 'POST',
      url: '/v1/seller/uploads/photos',
      headers: { ...seller, 'content-type': 'image/jpeg' },
      payload: await validJpeg(399, 399),
    });

    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ code: 'INVALID_PHOTO' });
    expect(storage.objects.size).toBe(0);

    await app.close();
  });

  it('rejects an unsupported photo type with INVALID_PHOTO', async () => {
    const { app, storage } = await buildUploadsApp();

    const res = await app.inject({
      method: 'POST',
      url: '/v1/seller/uploads/photos',
      headers: { ...seller, 'content-type': 'image/heic' },
      payload: garbage(10),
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
      payload: garbage(10),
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
      payload: garbage(PHOTO_MAX_BYTES + 1024 + 1),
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
      payload: garbage(10),
    });
    expect(buyerAttempt.statusCode).toBe(403);
    expect(buyerAttempt.json()).toMatchObject({ code: 'FORBIDDEN' });

    const anonymous = await app.inject({
      method: 'POST',
      url: '/v1/seller/uploads/photos',
      headers: { 'content-type': 'image/jpeg' },
      payload: garbage(10),
    });
    expect(anonymous.statusCode).toBe(401);

    await app.close();
  });

  it('rejects a founder without a linked seller account with NOT_FOUND', async () => {
    const { app, storage } = await buildUploadsApp();

    const res = await app.inject({
      method: 'POST',
      url: '/v1/seller/uploads/photos',
      headers: { ...founder, 'content-type': 'image/jpeg' },
      payload: await validJpeg(1200, 800),
    });

    expect(res.statusCode).toBe(404);
    expect(res.json()).toMatchObject({ code: 'NOT_FOUND' });
    expect(storage.objects.size).toBe(0);

    await app.close();
  });
});
