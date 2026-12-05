import {
  AppError,
  documentUploadResponseSchema,
  errorEnvelopeSchema,
  sellerDocumentListResponseSchema,
  sellerDocumentRecordBodySchema,
  sellerDocumentRecordResponseSchema,
} from '@justfishd/contracts';
import { isAllowedDocumentMime } from '@justfishd/domain';

import type { AppInstance } from '../app.js';
import { requireRole } from '../plugins/require-role.js';
import type { DocumentUploadServicePort } from '../services/document-upload-service.js';
import type { SellerDocumentServicePort } from '../services/seller-document-service.js';

declare module 'fastify' {
  interface FastifyInstance {
    documentUploadService: DocumentUploadServicePort;
    documentService: SellerDocumentServicePort;
  }
}

// Seller evidence documents (TB.5): two-step submission — raw upload to the
// private bucket, then a record row with kind and valid_until. Recording is
// the step the publish gate and the founder review rely on.
export function sellerDocumentRoutes(app: AppInstance): void {
  requireRole(app, 'seller');

  app.post(
    '/uploads/documents',
    {
      // A-11: upload bodies are up to DOCUMENT_MAX_BYTES, so the per-route
      // limit is far below the global default.
      config: {
        rateLimit: { max: 20, timeWindow: 60_000 },
      },
      // preParsing runs before content parsing, so unsupported media types
      // (docx, missing header) get the typed INVALID_DOCUMENT error instead
      // of a generic parser 415. Route-level: the record/list routes below
      // carry JSON bodies and must not be gated on the document MIME list.
      preParsing: async (request, _reply, payload) => {
        const contentType = request.headers['content-type'] ?? '';
        const mime = contentType.split(';')[0]?.trim().toLowerCase() ?? '';
        if (!isAllowedDocumentMime(mime)) {
          throw new AppError('INVALID_DOCUMENT', `Unsupported document type: ${mime}`);
        }
        return payload;
      },
      schema: {
        response: {
          201: documentUploadResponseSchema,
          400: errorEnvelopeSchema,
          401: errorEnvelopeSchema,
          403: errorEnvelopeSchema,
          404: errorEnvelopeSchema,
          429: errorEnvelopeSchema,
        },
      },
    },
    async (request, reply) => {
      if (!(request.body instanceof Uint8Array)) {
        throw new AppError('INVALID_DOCUMENT', 'Document body is required');
      }
      // Audit Medium 2c: uploads require a linked seller account, not just
      // the seller role.
      const sellerAccountId = await app.sellerAccountResolver.getSellerAccountIdByUser(
        request.session.userId,
      );
      if (sellerAccountId === undefined) {
        throw new AppError('NOT_FOUND', 'No seller account is linked to this user');
      }
      const contentType = request.headers['content-type'] ?? '';
      const mime = contentType.split(';')[0]?.trim().toLowerCase() ?? '';
      const uploaded = await app.documentUploadService.upload(request.body, mime);
      return reply.code(201).send(uploaded);
    },
  );

  app.post(
    '/documents',
    {
      schema: {
        body: sellerDocumentRecordBodySchema,
        response: {
          201: sellerDocumentRecordResponseSchema,
          400: errorEnvelopeSchema,
          401: errorEnvelopeSchema,
          403: errorEnvelopeSchema,
        },
      },
    },
    async (request, reply) => {
      const recorded = await app.documentService.create(
        { userId: request.session.userId },
        request.body,
      );
      return reply.code(201).send(recorded);
    },
  );

  app.get(
    '/documents',
    {
      schema: {
        response: {
          200: sellerDocumentListResponseSchema,
          401: errorEnvelopeSchema,
          403: errorEnvelopeSchema,
        },
      },
    },
    async (request) => {
      return app.documentService.list({ userId: request.session.userId });
    },
  );
}
