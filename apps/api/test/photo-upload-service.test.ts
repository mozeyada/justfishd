import { describe, expect, it } from 'vitest';

import { PHOTO_MAX_BYTES } from '@justfishd/domain';

import { FakeStorageProvider } from '../src/adapters/fake-storage-provider.js';
import { PhotoUploadService } from '../src/services/photo-upload-service.js';

const bytes = (size: number): Uint8Array => new Uint8Array(size).fill(7);

describe('PhotoUploadService', () => {
  it.each(['image/jpeg', 'image/png', 'image/webp'] as const)(
    'stores a %s photo under a random listings key',
    async (mime) => {
      const storage = new FakeStorageProvider();
      const service = new PhotoUploadService(storage);

      const uploaded = await service.upload(bytes(1024), mime);

      expect(uploaded.mime).toBe(mime);
      expect(uploaded.sizeBytes).toBe(1024);
      expect(uploaded.key).toMatch(/^listings\/[0-9a-f-]{36}\./);
      expect(storage.objects.get(uploaded.key)).toEqual({ bytes: bytes(1024), mime });
    },
  );

  it('generates a different key per upload', async () => {
    const service = new PhotoUploadService(new FakeStorageProvider());

    const first = await service.upload(bytes(10), 'image/jpeg');
    const second = await service.upload(bytes(10), 'image/jpeg');

    expect(first.key).not.toBe(second.key);
  });

  it('rejects unsupported and missing mime types with INVALID_PHOTO', async () => {
    const service = new PhotoUploadService(new FakeStorageProvider());

    for (const mime of ['image/heic', 'application/pdf', '']) {
      const attempt = service.upload(bytes(10), mime);
      await expect(attempt).rejects.toMatchObject({ code: 'INVALID_PHOTO', statusCode: 400 });
    }
  });

  it('rejects photos over the 10 MB cap without storing them', async () => {
    const storage = new FakeStorageProvider();
    const service = new PhotoUploadService(storage);

    const attempt = service.upload(bytes(PHOTO_MAX_BYTES + 1), 'image/jpeg');
    await expect(attempt).rejects.toMatchObject({ code: 'INVALID_PHOTO' });
    expect(storage.objects.size).toBe(0);
  });

  it('accepts a photo exactly at the cap', async () => {
    const service = new PhotoUploadService(new FakeStorageProvider());

    const uploaded = await service.upload(bytes(PHOTO_MAX_BYTES), 'image/png');

    expect(uploaded.sizeBytes).toBe(PHOTO_MAX_BYTES);
  });
});

describe('FakeStorageProvider', () => {
  it('stores, signs and deletes objects', async () => {
    const storage = new FakeStorageProvider();

    await storage.putObject('listings/a.jpg', bytes(5), 'image/jpeg');
    expect(await storage.signedGetUrl('listings/a.jpg', 900)).toBe(
      'https://storage.invalid/listings/a.jpg?ttl=900',
    );

    await storage.delete('listings/a.jpg');
    expect(storage.objects.has('listings/a.jpg')).toBe(false);
  });

  it('copies bytes on put so later mutation cannot change the stored object', async () => {
    const storage = new FakeStorageProvider();
    const mutable = bytes(3);

    await storage.putObject('k', mutable, 'image/png');
    mutable[0] = 99;

    expect(storage.objects.get('k')?.bytes[0]).toBe(7);
  });
});
