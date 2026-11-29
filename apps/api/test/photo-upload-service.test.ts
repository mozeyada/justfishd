import { describe, expect, it, vi } from 'vitest';

import { AppError } from '@justfishd/contracts';
import { PHOTO_MAX_BYTES } from '@justfishd/domain';

import { FakeStorageProvider } from '../src/adapters/fake-storage-provider.js';
import type {
  ProcessedPhoto,
  PhotoProcessingServicePort,
} from '../src/services/photo-processing-service.js';
import { PhotoUploadService } from '../src/services/photo-upload-service.js';

const bytes = (size: number): Uint8Array => new Uint8Array(size).fill(7);

// The real processor is covered by photo-processing-service.test.ts; here it is
// stubbed so upload-flow tests stay fast and independent of sharp.
function fakeProcessor(): {
  processor: PhotoProcessingServicePort;
  processMock: ReturnType<typeof vi.fn>;
} {
  const processMock = vi.fn((input: Uint8Array): Promise<ProcessedPhoto> =>
    Promise.resolve({ bytes: new Uint8Array(input.byteLength).fill(9), mime: 'image/jpeg' }),
  );
  return { processor: { process: processMock }, processMock };
}

describe('PhotoUploadService', () => {
  it.each(['image/jpeg', 'image/png', 'image/webp'] as const)(
    'stores the processed photo under a random listings jpg key for %s input',
    async (mime) => {
      const storage = new FakeStorageProvider();
      const { processor, processMock } = fakeProcessor();
      const service = new PhotoUploadService(storage, processor);

      const uploaded = await service.upload(bytes(1024), mime);

      expect(uploaded.mime).toBe('image/jpeg');
      expect(uploaded.sizeBytes).toBe(1024);
      expect(uploaded.key).toMatch(/^listings\/[0-9a-f-]{36}\.jpg$/);
      expect(storage.objects.get(uploaded.key)).toEqual({
        bytes: bytes(1024).fill(9),
        mime: 'image/jpeg',
      });
      expect(processMock).toHaveBeenCalledTimes(1);
    },
  );

  it('generates a different key per upload', async () => {
    const service = new PhotoUploadService(new FakeStorageProvider(), fakeProcessor().processor);

    const first = await service.upload(bytes(10), 'image/jpeg');
    const second = await service.upload(bytes(10), 'image/jpeg');

    expect(first.key).not.toBe(second.key);
  });

  it('rejects unsupported and missing mime types with INVALID_PHOTO without processing', async () => {
    const { processor, processMock } = fakeProcessor();
    const service = new PhotoUploadService(new FakeStorageProvider(), processor);

    for (const mime of ['image/heic', 'application/pdf', '']) {
      const attempt = service.upload(bytes(10), mime);
      await expect(attempt).rejects.toMatchObject({ code: 'INVALID_PHOTO', statusCode: 400 });
    }
    expect(processMock).not.toHaveBeenCalled();
  });

  it('rejects photos over the 10 MB cap without storing or processing them', async () => {
    const storage = new FakeStorageProvider();
    const { processor, processMock } = fakeProcessor();
    const service = new PhotoUploadService(storage, processor);

    const attempt = service.upload(bytes(PHOTO_MAX_BYTES + 1), 'image/jpeg');
    await expect(attempt).rejects.toMatchObject({ code: 'INVALID_PHOTO' });
    expect(storage.objects.size).toBe(0);
    expect(processMock).not.toHaveBeenCalled();
  });

  it('accepts a photo exactly at the cap', async () => {
    const { processor, processMock } = fakeProcessor();
    const service = new PhotoUploadService(new FakeStorageProvider(), processor);

    const uploaded = await service.upload(bytes(PHOTO_MAX_BYTES), 'image/png');

    expect(uploaded.sizeBytes).toBe(PHOTO_MAX_BYTES);
    expect(processMock).toHaveBeenCalledTimes(1);
  });

  it('propagates a processor INVALID_PHOTO rejection without storing', async () => {
    const storage = new FakeStorageProvider();
    const processor: PhotoProcessingServicePort = {
      process: vi.fn(() => Promise.reject(new AppError('INVALID_PHOTO', 'bad pixels'))),
    };
    const service = new PhotoUploadService(storage, processor);

    const attempt = service.upload(bytes(100), 'image/jpeg');
    await expect(attempt).rejects.toMatchObject({ code: 'INVALID_PHOTO' });
    expect(storage.objects.size).toBe(0);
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
