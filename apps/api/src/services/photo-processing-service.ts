import sharp from 'sharp';

import { AppError } from '@justfishd/contracts';
import {
  PHOTO_JPEG_QUALITY,
  PHOTO_RESIZE_MAX_EDGE_PX,
  isAllowedPhotoMime,
  isPhotoTooSmall,
} from '@justfishd/domain';

export interface ProcessedPhoto {
  readonly bytes: Uint8Array;
  readonly mime: 'image/jpeg';
}

export interface PhotoProcessingServicePort {
  process(bytes: Uint8Array): Promise<ProcessedPhoto>;
}

// V-PHOTO (D-07) server-side transform: apply the EXIF orientation to the
// pixels, resize to at most 1600 px on the longest edge without upscaling and
// re-encode as JPEG quality 80. sharp strips all metadata (EXIF/GPS included)
// by default — see V-SHARP in VERIFY-LOG.
export class PhotoProcessingService implements PhotoProcessingServicePort {
  async process(bytes: Uint8Array): Promise<ProcessedPhoto> {
    let metadata;
    try {
      metadata = await sharp(bytes).metadata();
    } catch {
      throw new AppError('INVALID_PHOTO', 'Photo could not be decoded');
    }
    if (metadata.width === undefined || metadata.height === undefined) {
      throw new AppError('INVALID_PHOTO', 'Photo could not be decoded');
    }
    if (!isAllowedPhotoMime(`image/${metadata.format}`)) {
      throw new AppError('INVALID_PHOTO', `Unsupported image data: ${metadata.format}`);
    }
    if (isPhotoTooSmall(metadata.autoOrient.width, metadata.autoOrient.height)) {
      throw new AppError('INVALID_PHOTO', 'Photo is smaller than the 400 px minimum');
    }

    const { data } = await sharp(bytes)
      .rotate()
      .resize({
        width: PHOTO_RESIZE_MAX_EDGE_PX,
        height: PHOTO_RESIZE_MAX_EDGE_PX,
        fit: 'inside',
        withoutEnlargement: true,
      })
      .jpeg({ quality: PHOTO_JPEG_QUALITY })
      .toUint8Array();
    return { bytes: new Uint8Array(data), mime: 'image/jpeg' };
  }
}
