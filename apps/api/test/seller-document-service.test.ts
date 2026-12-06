import { describe, expect, it } from 'vitest';

import { AppError, type SellerDocumentRecordBody } from '@justfishd/contracts';

import type { StorageProviderPort, StoredObjectMetadata } from '../src/ports/storage-provider.js';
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

function service(
  resolve: (userId: string) => string | undefined = () => SELLER_ID,
  // null means "no stored object" — an explicit undefined would trigger the
  // default parameter instead.
  stored: StoredObjectMetadata | null = {
    mime: 'application/pdf',
    sizeBytes: 1024,
    checksum: 'a'.repeat(64),
  },
): {
  service: SellerDocumentService;
  repository: SellerDocumentRepositoryPort & { created: SellerDocumentRow[] };
  storage: { headObject: (key: string) => Promise<StoredObjectMetadata | undefined> };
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
    getSellerAccountIdByUserAnyStatus: (userId) => Promise.resolve(resolve(userId)),
  };
  const storage: StorageProviderPort = {
    headObject: () => Promise.resolve(stored ?? undefined),
    putObject: () => Promise.resolve(),
    signedGetUrl: () => Promise.resolve('https://storage.invalid/object'),
    delete: () => Promise.resolve(),
  };
  return {
    service: new SellerDocumentService(membership, repository, storage),
    repository,
    storage,
  };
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

  it('refuses to record a key with no stored object (A-10)', async () => {
    const { service: svc, repository } = service(() => SELLER_ID, null);

    await expect(svc.create({ userId: 'fake_user_sam' }, body())).rejects.toSatisfy(
      (error: unknown) => error instanceof AppError && error.code === 'INVALID_DOCUMENT',
    );
    expect(repository.created).toHaveLength(0);
  });

  it.each([
    { mime: 'image/jpeg', sizeBytes: 1024, checksum: 'a'.repeat(64) },
    { mime: 'application/pdf', sizeBytes: 999, checksum: 'a'.repeat(64) },
    { mime: 'application/pdf', sizeBytes: 1024, checksum: 'b'.repeat(64) },
  ])('refuses to record when the stored object metadata differs (A-10): %j', async (stored) => {
    const { service: svc, repository } = service(() => SELLER_ID, stored);

    await expect(svc.create({ userId: 'fake_user_sam' }, body())).rejects.toSatisfy(
      (error: unknown) => error instanceof AppError && error.code === 'INVALID_DOCUMENT',
    );
    expect(repository.created).toHaveLength(0);
  });
});
