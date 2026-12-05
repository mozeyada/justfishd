import { createHash, randomUUID } from 'node:crypto';

import type { DocumentMimeTypeDto, DocumentUploadResponse } from '@justfishd/contracts';
import { AppError } from '@justfishd/contracts';
import { DOCUMENT_MAX_BYTES, isAllowedDocumentMime, sniffDocumentMime } from '@justfishd/domain';

import type { StorageProviderPort } from '../ports/storage-provider.js';

const MIME_EXTENSIONS: Record<DocumentMimeTypeDto, string> = {
  'application/pdf': 'pdf',
  'image/jpeg': 'jpg',
  'image/png': 'png',
};

export interface DocumentUploadServicePort {
  upload(bytes: Uint8Array, mime: string): Promise<DocumentUploadResponse>;
}

// Seller evidence-document upload (TB.5): raw body stored under a random
// key in the private bucket; the sha256 checksum lets the recording step
// (and the founder review) detect accidental reuse or tampering. The file is
// never served to buyers.
export class DocumentUploadService implements DocumentUploadServicePort {
  constructor(private readonly storage: StorageProviderPort) {}

  async upload(bytes: Uint8Array, mime: string): Promise<DocumentUploadResponse> {
    if (!isAllowedDocumentMime(mime)) {
      throw new AppError('INVALID_DOCUMENT', `Unsupported document type: ${mime}`);
    }
    if (bytes.byteLength === 0) {
      throw new AppError('INVALID_DOCUMENT', 'Document body is required');
    }
    if (bytes.byteLength > DOCUMENT_MAX_BYTES) {
      throw new AppError(
        'INVALID_DOCUMENT',
        `Document exceeds the ${DOCUMENT_MAX_BYTES}-byte limit`,
      );
    }
    // The declared Content-Type is not evidence (audit Finding 5a): the body
    // must actually be the declared format, so a disguised executable is
    // rejected before it reaches the bucket.
    const sniffed = sniffDocumentMime(bytes);
    if (sniffed === undefined || sniffed !== mime) {
      throw new AppError('INVALID_DOCUMENT', 'Document content does not match its declared type');
    }
    // Random object keys (TECH-DESIGN §9): the key never encodes seller or
    // document data, and the prefix keeps documents in the private bucket.
    const key = `seller-docs/${randomUUID()}.${MIME_EXTENSIONS[mime]}`;
    const checksum = createHash('sha256').update(bytes).digest('hex');
    await this.storage.putObject(key, bytes, mime);
    return { key, mime, sizeBytes: bytes.byteLength, checksum };
  }
}
