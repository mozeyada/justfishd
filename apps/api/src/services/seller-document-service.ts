import { AppError } from '@justfishd/contracts';
import type {
  SellerDocumentListResponse,
  SellerDocumentRecordBody,
  SellerDocumentRecordResponse,
} from '@justfishd/contracts';

import type { StorageProviderPort } from '../ports/storage-provider.js';
import type { SellerDocumentRow } from '../repositories/seller-document-repository.js';

export interface SellerDocumentActor {
  userId: string;
}

export interface SellerAccountResolverPort {
  getSellerAccountIdByUserAnyStatus(userId: string): Promise<string | undefined>;
}

export interface SellerDocumentRepositoryPort {
  create(input: {
    sellerAccountId: string;
    kind: SellerDocumentRecordBody['kind'];
    storageKey: string;
    mime: string;
    sizeBytes: number;
    checksum: string;
    validUntil: Date;
    uploadedBy: string;
  }): Promise<SellerDocumentRow>;
  listBySeller(sellerAccountId: string): Promise<SellerDocumentRow[]>;
}

export interface SellerDocumentServicePort {
  create(
    actor: SellerDocumentActor,
    body: SellerDocumentRecordBody,
  ): Promise<SellerDocumentRecordResponse>;
  list(actor: SellerDocumentActor): Promise<SellerDocumentListResponse>;
}

function toRecordResponse(row: SellerDocumentRow): SellerDocumentRecordResponse {
  return {
    id: row.id,
    kind: row.kind,
    mime: row.mime,
    sizeBytes: row.sizeBytes,
    validUntil: row.validUntil.toISOString(),
    createdAt: row.createdAt.toISOString(),
  };
}

// Second step of the two-step document submission (TB.5): the raw upload is
// already in the private bucket; recording links it to the seller with a
// kind and expiry. The founder reviews records visually.
export class SellerDocumentService implements SellerDocumentServicePort {
  constructor(
    private readonly membership: SellerAccountResolverPort,
    private readonly repository: SellerDocumentRepositoryPort,
    private readonly storage: StorageProviderPort,
  ) {}

  async create(
    actor: SellerDocumentActor,
    body: SellerDocumentRecordBody,
  ): Promise<SellerDocumentRecordResponse> {
    const sellerAccountId = await this.membership.getSellerAccountIdByUserAnyStatus(actor.userId);
    if (sellerAccountId === undefined) {
      throw new AppError('NOT_FOUND', 'Seller account not found');
    }
    // A-10: the client's mime/size/checksum are not evidence — verify them
    // against the stored object before the record row exists, so a record
    // can never point at an upload that is not in the bucket.
    const stored = await this.storage.headObject(body.storageKey);
    if (stored === undefined) {
      throw new AppError('INVALID_DOCUMENT', 'No uploaded document matches this key');
    }
    if (
      stored.mime !== body.mime ||
      stored.sizeBytes !== body.sizeBytes ||
      stored.checksum !== body.checksum
    ) {
      throw new AppError('INVALID_DOCUMENT', 'Document metadata does not match the stored object');
    }
    const row = await this.repository.create({
      sellerAccountId,
      kind: body.kind,
      storageKey: body.storageKey,
      mime: body.mime,
      sizeBytes: body.sizeBytes,
      checksum: body.checksum,
      validUntil: new Date(body.validUntil),
      uploadedBy: actor.userId,
    });
    return toRecordResponse(row);
  }

  async list(actor: SellerDocumentActor): Promise<SellerDocumentListResponse> {
    const sellerAccountId = await this.membership.getSellerAccountIdByUserAnyStatus(actor.userId);
    if (sellerAccountId === undefined) {
      throw new AppError('NOT_FOUND', 'Seller account not found');
    }
    const rows = await this.repository.listBySeller(sellerAccountId);
    return { documents: rows.map(toRecordResponse) };
  }
}
