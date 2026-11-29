import { randomUUID } from 'node:crypto';

import type { PhotoMimeTypeDto, PhotoUploadResponse } from '@justfishd/contracts';
import { AppError } from '@justfishd/contracts';
import { PHOTO_MAX_BYTES, isAllowedPhotoMime } from '@justfishd/domain';

import type { StorageProviderPort } from '../ports/storage-provider.js';

const MIME_EXTENSIONS: Record<PhotoMimeTypeDto, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

export interface PhotoUploadServicePort {
  upload(bytes: Uint8Array, mime: string): Promise<PhotoUploadResponse>;
}

export class PhotoUploadService implements PhotoUploadServicePort {
  constructor(private readonly storage: StorageProviderPort) {}

  async upload(bytes: Uint8Array, mime: string): Promise<PhotoUploadResponse> {
    // V-PHOTO (D-07): JPEG/PNG/WebP up to 10 MB. Pixel checks, HEIC
    // rejection, resize and signed-URL serving arrive with TB.7.
    if (!isAllowedPhotoMime(mime)) {
      throw new AppError('INVALID_PHOTO', `Unsupported photo type: ${mime}`);
    }
    if (bytes.byteLength > PHOTO_MAX_BYTES) {
      throw new AppError('INVALID_PHOTO', `Photo exceeds the ${PHOTO_MAX_BYTES}-byte limit`);
    }
    // Random object keys (TECH-DESIGN §9): the key never encodes seller or
    // listing data.
    const key = `listings/${randomUUID()}.${MIME_EXTENSIONS[mime]}`;
    await this.storage.putObject(key, bytes, mime);
    return { key, mime, sizeBytes: bytes.byteLength };
  }
}
