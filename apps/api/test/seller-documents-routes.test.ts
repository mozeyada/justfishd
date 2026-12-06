import { createHash } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import {
  documentUploadResponseSchema,
  sellerDocumentRecordResponseSchema,
} from '@justfishd/contracts';
import { DOCUMENT_MAX_BYTES } from '@justfishd/domain';

import { FakeAuditWriter } from '../src/adapters/fake-audit-writer.js';
import { FakeStorageProvider } from '../src/adapters/fake-storage-provider.js';
import { buildApp } from '../src/app.js';
import type { Env } from '../src/env.js';
import type { SellerDocumentRow } from '../src/repositories/seller-document-repository.js';
import { DocumentUploadService } from '../src/services/document-upload-service.js';
import { SellerDocumentService } from '../src/services/seller-document-service.js';

const env: Env = {
  DATABASE_URL: 'postgres://justfishd_app:justfishd_app@localhost:5432/justfishd',
  API_PORT: 4000,
  LOG_LEVEL: 'silent',
  NODE_ENV: 'test',
  IDENTITY_PROVIDER: 'fake',
  FOUNDER_ALLOWLIST: 'fake_user_zee',
};

const buyer = { authorization: 'Bearer fake_buyer_alice' };
const seller = { authorization: 'Bearer fake_seller_sam' };
const founder = { authorization: 'Bearer fake_founder_zee' };

const SELLER_ID = '11111111-1111-4111-8111-111111111111';

const samMembership = {
  isApprovedMember: (userId: string) => Promise.resolve(userId === 'fake_user_sam'),
  getSellerAccountIdByUser: (userId: string) =>
    Promise.resolve(userId === 'fake_user_sam' ? SELLER_ID : undefined),
  getSellerAccountIdByUserAnyStatus: (userId: string) =>
    Promise.resolve(userId === 'fake_user_sam' ? SELLER_ID : undefined),
};

async function buildDocumentsApp(membership: typeof samMembership = samMembership): Promise<{
  app: Awaited<ReturnType<typeof buildApp>>;
  storage: FakeStorageProvider;
  records: SellerDocumentRow[];
}> {
  const storage = new FakeStorageProvider();
  const records: SellerDocumentRow[] = [];
  const documents = new SellerDocumentService(
    membership,
    {
      create(input): Promise<SellerDocumentRow> {
        const row: SellerDocumentRow = {
          id: '22222222-2222-4222-8222-222222222222',
          sellerAccountId: input.sellerAccountId,
          vesselId: null,
          kind: input.kind,
          storageKey: input.storageKey,
          mime: input.mime,
          sizeBytes: input.sizeBytes,
          checksum: input.checksum,
          validUntil: input.validUntil,
          uploadedBy: input.uploadedBy,
          createdAt: new Date('2026-11-29T12:00:00.000Z'),
          updatedAt: new Date('2026-11-29T12:00:00.000Z'),
        };
        records.push(row);
        return Promise.resolve(row);
      },
      listBySeller(sellerAccountId: string): Promise<SellerDocumentRow[]> {
        return Promise.resolve(records.filter((row) => row.sellerAccountId === sellerAccountId));
      },
    },
    storage,
  );
  const app = await buildApp(env, {
    sellerMembership: membership,
    sellerAccountResolver: membership,
    auditWriter: new FakeAuditWriter(),
    storageProvider: storage,
    documentService: documents,
    documentUploadService: new DocumentUploadService(storage),
  });
  return { app, storage, records };
}

function pdf(bytes: number): Buffer {
  const header = Buffer.from('%PDF-1.4\n');
  return Buffer.concat([header, Buffer.alloc(Math.max(bytes - header.byteLength, 0), 9)]);
}

function garbage(bytes: number): Buffer {
  return Buffer.alloc(bytes, 7);
}

function png(bytes: number): Buffer {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return Buffer.concat([signature, Buffer.alloc(Math.max(bytes - signature.byteLength, 0), 9)]);
}

function recordBody(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    storageKey: 'seller-docs/22222222-2222-4222-8222-222222222222.pdf',
    kind: 'fishing_authority',
    mime: 'application/pdf',
    sizeBytes: 2048,
    checksum: 'a'.repeat(64),
    validUntil: '2027-06-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('seller document routes', () => {
  it('stores an uploaded document under a private random key with its checksum', async () => {
    const { app, storage } = await buildDocumentsApp();
    const bytes = pdf(2048);

    const res = await app.inject({
      method: 'POST',
      url: '/v1/seller/uploads/documents',
      headers: { ...seller, 'content-type': 'application/pdf' },
      payload: bytes,
    });

    expect(res.statusCode).toBe(201);
    const body = documentUploadResponseSchema.parse(res.json());
    expect(body.mime).toBe('application/pdf');
    expect(body.sizeBytes).toBe(2048);
    expect(body.key).toMatch(/^seller-docs\/[0-9a-f-]{36}\.pdf$/);
    expect(body.checksum).toBe(createHash('sha256').update(bytes).digest('hex'));
    expect(storage.objects.get(body.key)?.bytes).toEqual(new Uint8Array(bytes));

    await app.close();
  });

  it('rejects unsupported document types and missing content types with INVALID_DOCUMENT', async () => {
    const { app, storage } = await buildDocumentsApp();

    const unsupported = await app.inject({
      method: 'POST',
      url: '/v1/seller/uploads/documents',
      headers: { ...seller, 'content-type': 'application/msword' },
      payload: pdf(10),
    });
    expect(unsupported.statusCode).toBe(400);
    expect(unsupported.json()).toMatchObject({ code: 'INVALID_DOCUMENT' });

    const missingType = await app.inject({
      method: 'POST',
      url: '/v1/seller/uploads/documents',
      headers: seller,
      payload: pdf(10),
    });
    expect(missingType.statusCode).toBe(400);
    expect(missingType.json()).toMatchObject({ code: 'INVALID_DOCUMENT' });

    expect(storage.objects.size).toBe(0);

    await app.close();
  });

  it('rejects empty and oversized document bodies', async () => {
    const { app, storage } = await buildDocumentsApp();

    const empty = await app.inject({
      method: 'POST',
      url: '/v1/seller/uploads/documents',
      headers: { ...seller, 'content-type': 'application/pdf' },
      payload: Buffer.alloc(0),
    });
    expect(empty.statusCode).toBe(400);
    expect(empty.json()).toMatchObject({ code: 'INVALID_DOCUMENT' });

    const oversized = await app.inject({
      method: 'POST',
      url: '/v1/seller/uploads/documents',
      headers: { ...seller, 'content-type': 'application/pdf' },
      payload: pdf(DOCUMENT_MAX_BYTES + 1024 + 1),
    });
    expect(oversized.statusCode).toBe(413);
    expect(oversized.json()).toMatchObject({ code: 'VALIDATION_FAILED' });

    expect(storage.objects.size).toBe(0);

    await app.close();
  });

  it('rejects bodies whose bytes do not match the declared document type', async () => {
    const { app, storage } = await buildDocumentsApp();

    const disguisedExecutable = await app.inject({
      method: 'POST',
      url: '/v1/seller/uploads/documents',
      headers: { ...seller, 'content-type': 'application/pdf' },
      payload: garbage(100),
    });
    expect(disguisedExecutable.statusCode).toBe(400);
    expect(disguisedExecutable.json()).toMatchObject({ code: 'INVALID_DOCUMENT' });

    const pngAsJpeg = await app.inject({
      method: 'POST',
      url: '/v1/seller/uploads/documents',
      headers: { ...seller, 'content-type': 'image/jpeg' },
      payload: png(100),
    });
    expect(pngAsJpeg.statusCode).toBe(400);
    expect(pngAsJpeg.json()).toMatchObject({ code: 'INVALID_DOCUMENT' });

    expect(storage.objects.size).toBe(0);

    await app.close();
  });

  it('records a document with kind and expiry, then lists it', async () => {
    const { app, storage, records } = await buildDocumentsApp();
    const bytes = pdf(2048);
    // The record route must verify the object exists in the bucket (A-10), so
    // seed the stored upload the record body refers to.
    await storage.putObject(
      'seller-docs/22222222-2222-4222-8222-222222222222.pdf',
      new Uint8Array(bytes),
      'application/pdf',
    );

    const created = await app.inject({
      method: 'POST',
      url: '/v1/seller/documents',
      headers: seller,
      payload: recordBody({
        sizeBytes: 2048,
        checksum: createHash('sha256').update(bytes).digest('hex'),
      }),
    });
    expect(created.statusCode).toBe(201);
    const createdBody = sellerDocumentRecordResponseSchema.parse(created.json());
    expect(createdBody).toMatchObject({
      kind: 'fishing_authority',
      mime: 'application/pdf',
      sizeBytes: 2048,
      validUntil: '2027-06-01T00:00:00.000Z',
    });
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({
      sellerAccountId: SELLER_ID,
      uploadedBy: 'fake_user_sam',
      checksum: createHash('sha256').update(bytes).digest('hex'),
    });

    const listed = await app.inject({
      method: 'GET',
      url: '/v1/seller/documents',
      headers: seller,
    });
    expect(listed.statusCode).toBe(200);
    expect(listed.json()).toMatchObject({
      documents: [{ id: '22222222-2222-4222-8222-222222222222', kind: 'fishing_authority' }],
    });

    await app.close();
  });

  it('refuses to record a document that was never uploaded (A-10)', async () => {
    const { app, records } = await buildDocumentsApp();

    const res = await app.inject({
      method: 'POST',
      url: '/v1/seller/documents',
      headers: seller,
      payload: recordBody(),
    });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ code: 'INVALID_DOCUMENT' });
    expect(records).toHaveLength(0);

    await app.close();
  });

  it('refuses to record when the metadata does not match the stored object (A-10)', async () => {
    const { app, storage, records } = await buildDocumentsApp();
    // Stored bytes differ from the claimed size and checksum.
    await storage.putObject(
      'seller-docs/22222222-2222-4222-8222-222222222222.pdf',
      new Uint8Array(pdf(100)),
      'application/pdf',
    );

    const res = await app.inject({
      method: 'POST',
      url: '/v1/seller/documents',
      headers: seller,
      payload: recordBody(),
    });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ code: 'INVALID_DOCUMENT' });
    expect(records).toHaveLength(0);

    await app.close();
  });

  it('rejects a record body that escapes the seller-docs key prefix or the mime list', async () => {
    const { app, records } = await buildDocumentsApp();

    const wrongKey = await app.inject({
      method: 'POST',
      url: '/v1/seller/documents',
      headers: seller,
      payload: recordBody({ storageKey: 'listings/22222222-2222-4222-8222-222222222222.pdf' }),
    });
    expect(wrongKey.statusCode).toBe(400);
    expect(wrongKey.json()).toMatchObject({ code: 'VALIDATION_FAILED' });

    const wrongMime = await app.inject({
      method: 'POST',
      url: '/v1/seller/documents',
      headers: seller,
      payload: recordBody({ mime: 'image/webp' }),
    });
    expect(wrongMime.statusCode).toBe(400);
    expect(wrongMime.json()).toMatchObject({ code: 'VALIDATION_FAILED' });

    // A-10: keys must be the exact v4-UUID shape the upload route issues;
    // a plain 36-char dash string is not enough.
    const nonV4Key = await app.inject({
      method: 'POST',
      url: '/v1/seller/documents',
      headers: seller,
      payload: recordBody({
        storageKey: 'seller-docs/aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa.pdf',
      }),
    });
    expect(nonV4Key.statusCode).toBe(400);
    expect(nonV4Key.json()).toMatchObject({ code: 'VALIDATION_FAILED' });

    expect(records).toHaveLength(0);

    await app.close();
  });

  it('denies buyers and anonymous callers on every document route', async () => {
    const { app } = await buildDocumentsApp();

    const buyerUpload = await app.inject({
      method: 'POST',
      url: '/v1/seller/uploads/documents',
      headers: { ...buyer, 'content-type': 'application/pdf' },
      payload: pdf(10),
    });
    expect(buyerUpload.statusCode).toBe(403);
    expect(buyerUpload.json()).toMatchObject({ code: 'FORBIDDEN' });

    const anonymous = await app.inject({
      method: 'GET',
      url: '/v1/seller/documents',
    });
    expect(anonymous.statusCode).toBe(401);

    const buyerRecord = await app.inject({
      method: 'POST',
      url: '/v1/seller/documents',
      headers: buyer,
      payload: recordBody(),
    });
    expect(buyerRecord.statusCode).toBe(403);

    await app.close();
  });

  it('rejects a founder without a linked seller account with NOT_FOUND', async () => {
    const { app, storage } = await buildDocumentsApp();

    const res = await app.inject({
      method: 'POST',
      url: '/v1/seller/uploads/documents',
      headers: { ...founder, 'content-type': 'application/pdf' },
      payload: pdf(2048),
    });

    expect(res.statusCode).toBe(404);
    expect(res.json()).toMatchObject({ code: 'NOT_FOUND' });
    expect(storage.objects.size).toBe(0);

    await app.close();
  });

  it('lets a draft-account applicant attach evidence documents (A-08)', async () => {
    const applicantMembership = {
      isApprovedMember: () => Promise.resolve(false),
      getSellerAccountIdByUser: () => Promise.resolve(undefined),
      getSellerAccountIdByUserAnyStatus: (userId: string) =>
        Promise.resolve(userId === 'fake_user_alice' ? SELLER_ID : undefined),
    };
    const { app, records } = await buildDocumentsApp(applicantMembership);
    const bytes = pdf(2048);

    const uploaded = await app.inject({
      method: 'POST',
      url: '/v1/seller/uploads/documents',
      headers: { ...buyer, 'content-type': 'application/pdf' },
      payload: bytes,
    });
    expect(uploaded.statusCode).toBe(201);
    const uploadedBody = documentUploadResponseSchema.parse(uploaded.json());

    const recorded = await app.inject({
      method: 'POST',
      url: '/v1/seller/documents',
      headers: buyer,
      payload: recordBody({
        storageKey: uploadedBody.key,
        mime: uploadedBody.mime,
        sizeBytes: uploadedBody.sizeBytes,
        checksum: uploadedBody.checksum,
      }),
    });
    expect(recorded.statusCode).toBe(201);
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({ sellerAccountId: SELLER_ID, uploadedBy: 'fake_user_alice' });

    const listed = await app.inject({ method: 'GET', url: '/v1/seller/documents', headers: buyer });
    expect(listed.statusCode).toBe(200);
    expect(listed.json()).toMatchObject({ documents: [{ kind: 'fishing_authority' }] });

    await app.close();
  });
});
