import { AppError, errorEnvelopeSchema, photoUploadResponseSchema } from '@justfishd/contracts';
import { isAllowedPhotoMime } from '@justfishd/domain';

import type { AppInstance } from '../app.js';
import { requireRole } from '../plugins/require-role.js';
import type { PhotoUploadServicePort } from '../services/photo-upload-service.js';

declare module 'fastify' {
  interface FastifyInstance {
    photoUploadService: PhotoUploadServicePort;
  }
}

// Seller photo upload (TB.4): raw image body parsed by the content-type
// parsers registered in app.ts; MIME and size validation live in the
// service. Pixel checks, resize and signed-URL serving arrive with TB.7.
export function uploadRoutes(app: AppInstance): void {
  requireRole(app, 'seller');

  // preParsing runs before content parsing, so unsupported media types
  // (HEIC, missing header) get the typed INVALID_PHOTO error instead of a
  // generic parser 415.
  app.addHook('preParsing', async (request, _reply, payload) => {
    const contentType = request.headers['content-type'] ?? '';
    const mime = contentType.split(';')[0]?.trim().toLowerCase() ?? '';
    if (!isAllowedPhotoMime(mime)) {
      throw new AppError('INVALID_PHOTO', `Unsupported photo type: ${mime}`);
    }
    return payload;
  });

  app.post(
    '/uploads/photos',
    {
      schema: {
        response: {
          201: photoUploadResponseSchema,
          400: errorEnvelopeSchema,
          401: errorEnvelopeSchema,
          403: errorEnvelopeSchema,
        },
      },
    },
    async (request, reply) => {
      if (!(request.body instanceof Uint8Array)) {
        throw new AppError('INVALID_PHOTO', 'Photo body is required');
      }
      const contentType = request.headers['content-type'] ?? '';
      const mime = contentType.split(';')[0]?.trim().toLowerCase() ?? '';
      const uploaded = await app.photoUploadService.upload(request.body, mime);
      return reply.code(201).send(uploaded);
    },
  );
}
