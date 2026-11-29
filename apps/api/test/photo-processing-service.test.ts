import sharp from 'sharp';
import { describe, expect, it } from 'vitest';

import { PHOTO_MIN_EDGE_PX, PHOTO_RESIZE_MAX_EDGE_PX } from '@justfishd/domain';

import { PhotoProcessingService } from '../src/services/photo-processing-service.js';

const solidJpeg = async (width: number, height: number): Promise<Uint8Array> =>
  new Uint8Array(
    await sharp({ create: { width, height, channels: 3, background: '#336699' } })
      .jpeg()
      .toBuffer(),
  );

const solidPng = async (width: number, height: number): Promise<Uint8Array> =>
  new Uint8Array(
    await sharp({ create: { width, height, channels: 3, background: '#336699' } })
      .png()
      .toBuffer(),
  );

const metadataOf = (bytes: Uint8Array) => sharp(Buffer.from(bytes)).metadata();

describe('PhotoProcessingService', () => {
  it('resizes a large JPEG to the 1600 px cap and re-encodes as JPEG', async () => {
    const service = new PhotoProcessingService();

    const processed = await service.process(await solidJpeg(3000, 2000));

    expect(processed.mime).toBe('image/jpeg');
    const metadata = await metadataOf(processed.bytes);
    expect(metadata.format).toBe('jpeg');
    expect(metadata.width).toBe(PHOTO_RESIZE_MAX_EDGE_PX);
    expect(metadata.height).toBe(1067);
  });

  it('fits a portrait image within the cap on the longest edge', async () => {
    const service = new PhotoProcessingService();

    const processed = await service.process(await solidJpeg(2000, 3000));

    const metadata = await metadataOf(processed.bytes);
    expect(metadata.width).toBe(1067);
    expect(metadata.height).toBe(PHOTO_RESIZE_MAX_EDGE_PX);
  });

  it('does not upscale a small PNG but converts it to JPEG', async () => {
    const service = new PhotoProcessingService();

    const processed = await service.process(await solidPng(500, 500));

    expect(processed.mime).toBe('image/jpeg');
    const metadata = await metadataOf(processed.bytes);
    expect(metadata.format).toBe('jpeg');
    expect(metadata.width).toBe(500);
    expect(metadata.height).toBe(500);
  });

  it('keeps a portrait image inside the cap without upscaling the short edge', async () => {
    const service = new PhotoProcessingService();

    const processed = await service.process(await solidPng(800, 1200));

    const metadata = await metadataOf(processed.bytes);
    expect(metadata.width).toBe(800);
    expect(metadata.height).toBe(1200);
  });

  it('accepts the minimum 400 px image', async () => {
    const service = new PhotoProcessingService();

    const processed = await service.process(await solidJpeg(PHOTO_MIN_EDGE_PX, PHOTO_MIN_EDGE_PX));

    const metadata = await metadataOf(processed.bytes);
    expect(metadata.width).toBe(PHOTO_MIN_EDGE_PX);
  });

  it('rejects an image below the 400 px minimum with INVALID_PHOTO', async () => {
    const service = new PhotoProcessingService();

    const attempt = service.process(await solidJpeg(399, 399));
    await expect(attempt).rejects.toMatchObject({ code: 'INVALID_PHOTO', statusCode: 400 });
  });

  it('applies EXIF orientation to the pixels and strips the metadata', async () => {
    const service = new PhotoProcessingService();
    const oriented = new Uint8Array(
      await sharp({ create: { width: 400, height: 300, channels: 3, background: '#336699' } })
        .jpeg()
        .withMetadata({ orientation: 6 })
        .toBuffer(),
    );

    const processed = await service.process(oriented);

    const metadata = await metadataOf(processed.bytes);
    expect(metadata.width).toBe(300);
    expect(metadata.height).toBe(400);
    expect(metadata.orientation).toBeUndefined();
    expect(metadata.exif).toBeUndefined();
  });

  it('rejects undecodable bytes with INVALID_PHOTO', async () => {
    const service = new PhotoProcessingService();

    const attempt = service.process(new Uint8Array(64).fill(7));
    await expect(attempt).rejects.toMatchObject({ code: 'INVALID_PHOTO', statusCode: 400 });
  });

  it('rejects a non-photo image format with INVALID_PHOTO', async () => {
    const service = new PhotoProcessingService();
    const gif = new Uint8Array(
      await sharp({ create: { width: 800, height: 600, channels: 3, background: '#336699' } })
        .gif()
        .toBuffer(),
    );

    const attempt = service.process(gif);
    await expect(attempt).rejects.toMatchObject({ code: 'INVALID_PHOTO', statusCode: 400 });
  });
});
