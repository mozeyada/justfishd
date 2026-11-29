import { randomUUID } from 'node:crypto';

import type { PhotoUploadResponse } from '@justfishd/contracts';
import { AppError } from '@justfishd/contracts';
import { PHOTO_MAX_BYTES, isAllowedPhotoMime } from '@justfishd/domain';

import type { StorageProviderPort } from '../ports/storage-provider.js';
import type { PhotoProcessingServicePort } from './photo-processing-service.js';

export interface PhotoUploadServicePort {
  upload(bytes: Uint8Array, mime: string): Promise<PhotoUploadResponse>;
}

// V-PHOTO (D-07): client-declared mime checked first, then decode/pixel checks
// and the server-side transform run before anything is stored. The stored
// object is always the processed JPEG.
export class PhotoUploadService implements PhotoUploadServicePort {
  constructor(
    private readonly storage: StorageProviderPort,
    private readonly processor: PhotoProcessingServicePort,
  ) {}

  async upload(bytes: Uint8Array, mime: string): Promise<PhotoUploadResponse> {
    if (!isAllowedPhotoMime(mime)) {
      throw new AppError('INVALID_PHOTO', `Unsupported photo type: ${mime}`);
    }
    if (bytes.byteLength > PHOTO_MAX_BYTES) {
      throw new AppError('INVALID_PHOTO', `Photo exceeds the ${PHOTO_MAX_BYTES}-byte limit`);
    }
    const processed = await this.processor.process(bytes);
    // Random object keys (TECH-DESIGN §9): the key never encodes seller or
    // listing data.
    const key = `listings/${randomUUID()}.jpg`;
    await this.storage.putObject(key, processed.bytes, processed.mime);
    return { key, mime: processed.mime, sizeBytes: processed.bytes.byteLength };
  }
}
