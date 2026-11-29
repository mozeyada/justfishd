import { describe, expect, it } from 'vitest';

import { AppError, type SellerDocumentRecordBody } from '@justfishd/contracts';

import type { SellerDocumentRow } from '../src/repositories/seller-document-repository.js';
import {
  SellerDocumentService,
  type SellerAccountResolverPort,
  type SellerDocumentRepositoryPort,
} from '../src/services/seller-document-service.js';

const SELLER_ID = '11111111-1111-4111-8111-111111111111';
const DOC_ID = '22222222-2222-4222-8222-222222222222';

function row(overrides: Partial<SellerDocumentRow> = {}): SellerDocumentRow {
  return {
    id: DOC_ID,
    sellerAccountId: SELLER_ID,
    vesselId: null,
    kind: 'fishing_authority',
    storageKey: 'seller-docs/22222222-2222-4222-8222-222222222222.pdf',
    mime: 'application/pdf',
    sizeBytes: 1024,
    checksum: 'a'.repeat(64),
    validUntil: new Date('2027-06-01T00:00:00.000Z'),
    uploadedBy: 'fake_user_sam',
    createdAt: new Date('2026-11-29T12:00:00.000Z'),
    updatedAt: new Date('2026-11-29T12:00:00.000Z'),
    ...overrides,
  };
}

function body(overrides: Partial<SellerDocumentRecordBody> = {}): SellerDocumentRecordBody {
  return {
    storageKey: 'seller-docs/22222222-2222-4222-8222-222222222222.pdf',
    kind: 'fishing_authority',
    mime: 'application/pdf',
    sizeBytes: 1024,
    checksum: 'a'.repeat(64),
    validUntil: '2027-06-01T00:00:00.000Z',
    ...overrides,
  };
}

function service(resolve: (userId: string) => string | undefined = () => SELLER_ID): {
  service: SellerDocumentService;
  repository: SellerDocumentRepositoryPort & { created: SellerDocumentRow[] };
} {
  const repository = {
    created: [] as SellerDocumentRow[],
    create(input: {
      sellerAccountId: string;
      kind: SellerDocumentRecordBody['kind'];
      storageKey: string;
      mime: string;
      sizeBytes: number;
      checksum: string;
      validUntil: Date;
      uploadedBy: string;
    }): Promise<SellerDocumentRow> {
      const created = row({
        sellerAccountId: input.sellerAccountId,
        kind: input.kind,
        storageKey: input.storageKey,
        mime: input.mime,
        sizeBytes: input.sizeBytes,
        checksum: input.checksum,
        validUntil: input.validUntil,
        uploadedBy: input.uploadedBy,
      });
      this.created.push(created);
      return Promise.resolve(created);
    },
    listBySeller(sellerAccountId: string): Promise<SellerDocumentRow[]> {
      return Promise.resolve(this.created.filter((r) => r.sellerAccountId === sellerAccountId));
    },
  };
  const membership: SellerAccountResolverPort = {
    getSellerAccountIdByUser: (userId) => Promise.resolve(resolve(userId)),
  };
  return { service: new SellerDocumentService(membership, repository), repository };
}

describe('SellerDocumentService', () => {
  it('records a document for the resolved seller account', async () => {
    const { service: svc, repository } = service();

    const result = await svc.create({ userId: 'fake_user_sam' }, body());

    expect(result).toMatchObject({
      id: DOC_ID,
      kind: 'fishing_authority',
      mime: 'application/pdf',
      sizeBytes: 1024,
      validUntil: '2027-06-01T00:00:00.000Z',
      createdAt: '2026-11-29T12:00:00.000Z',
    });
    expect(repository.created[0]).toMatchObject({
      sellerAccountId: SELLER_ID,
      uploadedBy: 'fake_user_sam',
    });
  });

  it('lists the records of the resolved seller account', async () => {
    const { service: svc, repository } = service();
    repository.created.push(row());

    const result = await svc.list({ userId: 'fake_user_sam' });

    expect(result.documents).toHaveLength(1);
    expect(result.documents[0]).toMatchObject({ id: DOC_ID, kind: 'fishing_authority' });
  });

  it('returns NOT_FOUND for a user without a seller account', async () => {
    const { service: svc } = service(() => undefined);

    await expect(svc.create({ userId: 'fake_buyer_alice' }, body())).rejects.toSatisfy(
      (error: unknown) => error instanceof AppError && error.code === 'NOT_FOUND',
    );
    await expect(svc.list({ userId: 'fake_buyer_alice' })).rejects.toSatisfy(
      (error: unknown) => error instanceof AppError && error.code === 'NOT_FOUND',
    );
  });
});
