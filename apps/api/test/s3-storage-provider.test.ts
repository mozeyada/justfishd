import { createHash } from 'node:crypto';

import type { Mock } from 'vitest';
import { describe, expect, it, vi } from 'vitest';

import * as s3Module from '@aws-sdk/client-s3';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

import type { Env } from '../src/env.js';
import { loadEnv } from '../src/env.js';
import {
  CHECKSUM_METADATA_KEY,
  createS3StorageProvider,
  S3StorageProvider,
} from '../src/adapters/s3-storage-provider.js';

vi.mock('@aws-sdk/client-s3', () => {
  const created: Array<{ config: unknown; send: Mock<(command: unknown) => Promise<unknown>> }> =
    [];
  class MockS3Client {
    send = vi.fn<(command: unknown) => Promise<unknown>>();
    constructor(public readonly config: unknown) {
      created.push(this);
    }
  }
  class MockCommand {
    readonly input: unknown;
    constructor(input: unknown) {
      this.input = input;
    }
  }
  return {
    S3Client: MockS3Client,
    PutObjectCommand: MockCommand,
    HeadObjectCommand: MockCommand,
    GetObjectCommand: MockCommand,
    DeleteObjectCommand: MockCommand,
    __created: created,
  };
});

vi.mock('@aws-sdk/s3-request-presigner', () => ({
  getSignedUrl: vi.fn<(client: unknown, command: unknown, options: unknown) => Promise<string>>(),
}));

type MockClient = { send: Mock<(command: unknown) => Promise<unknown>> };
type MockCommandWithInput = { input: Record<string, unknown> };

function createdClients(): Array<{ config: Record<string, unknown> } & MockClient> {
  return (
    s3Module as unknown as { __created: Array<{ config: Record<string, unknown> } & MockClient> }
  ).__created;
}

function sendOf(client: S3Client): Mock<(command: unknown) => Promise<unknown>> {
  return (client as unknown as MockClient).send;
}

function commandInput(command: unknown): Record<string, unknown> {
  return (command as MockCommandWithInput).input;
}

describe('S3StorageProvider', () => {
  it('puts an object with content type and sha256 checksum metadata', async () => {
    const client = new S3Client();
    const provider = new S3StorageProvider(client, 'test-bucket');
    const send = sendOf(client);
    const bytes = new Uint8Array([1, 2, 3, 4]);

    await provider.putObject('docs/abc.pdf', bytes, 'application/pdf');

    expect(send).toHaveBeenCalledTimes(1);
    const command = send.mock.calls[0]?.[0];
    expect(command).toBeInstanceOf(PutObjectCommand);
    const input = commandInput(command);
    expect(input.Bucket).toBe('test-bucket');
    expect(input.Key).toBe('docs/abc.pdf');
    expect(input.ContentType).toBe('application/pdf');
    const metadata = input.Metadata as Record<string, unknown>;
    expect(metadata[CHECKSUM_METADATA_KEY]).toBe(createHash('sha256').update(bytes).digest('hex'));
  });

  it('signs a get URL for the given TTL', async () => {
    const client = new S3Client();
    const provider = new S3StorageProvider(client, 'test-bucket');
    vi.mocked(getSignedUrl).mockResolvedValue('https://signed.invalid/photos/a.jpg');

    await expect(provider.signedGetUrl('photos/a.jpg', 900)).resolves.toBe(
      'https://signed.invalid/photos/a.jpg',
    );
    expect(getSignedUrl).toHaveBeenCalledWith(client, expect.any(GetObjectCommand), {
      expiresIn: 900,
    });
  });

  it('returns object metadata from a head request', async () => {
    const client = new S3Client();
    const provider = new S3StorageProvider(client, 'test-bucket');
    sendOf(client).mockResolvedValueOnce({
      ContentType: 'application/pdf',
      ContentLength: 12,
      Metadata: { [CHECKSUM_METADATA_KEY]: 'abc123' },
    });

    await expect(provider.headObject('docs/a.pdf')).resolves.toEqual({
      mime: 'application/pdf',
      sizeBytes: 12,
      checksum: 'abc123',
    });
    expect(sendOf(client).mock.calls[0]?.[0]).toBeInstanceOf(HeadObjectCommand);
  });

  it('returns undefined for a missing object', async () => {
    const client = new S3Client();
    const provider = new S3StorageProvider(client, 'test-bucket');
    sendOf(client).mockRejectedValueOnce(
      Object.assign(new Error('NotFound'), { name: 'NotFound' }),
    );

    await expect(provider.headObject('docs/missing.pdf')).resolves.toBeUndefined();
  });

  it('fails closed when head metadata is incomplete', async () => {
    const client = new S3Client();
    const provider = new S3StorageProvider(client, 'test-bucket');
    sendOf(client).mockResolvedValueOnce({
      ContentType: 'application/pdf',
      ContentLength: 12,
      Metadata: {},
    });

    await expect(provider.headObject('docs/foreign.pdf')).resolves.toBeUndefined();
  });

  it('rethrows non-NotFound head failures', async () => {
    const client = new S3Client();
    const provider = new S3StorageProvider(client, 'test-bucket');
    sendOf(client).mockRejectedValueOnce(new Error('AccessDenied'));

    await expect(provider.headObject('docs/a.pdf')).rejects.toThrow('AccessDenied');
  });

  it('deletes an object', async () => {
    const client = new S3Client();
    const provider = new S3StorageProvider(client, 'test-bucket');
    const send = sendOf(client);

    await provider.delete('docs/a.pdf');

    expect(send).toHaveBeenCalledTimes(1);
    const command = send.mock.calls[0]?.[0];
    expect(command).toBeInstanceOf(DeleteObjectCommand);
    expect(commandInput(command).Key).toBe('docs/a.pdf');
  });
});

describe('createS3StorageProvider', () => {
  const bucketEnv = loadEnv({
    DATABASE_URL: 'postgres://x',
    STORAGE_PROVIDER: 's3',
    BUCKET_ENDPOINT: 'https://t3.storageapi.dev',
    BUCKET_REGION: 'auto',
    BUCKET_NAME: 'bucket',
    BUCKET_ACCESS_KEY_ID: 'key',
    BUCKET_SECRET_ACCESS_KEY: 'secret',
  });

  it('fails closed when a bucket variable is missing', () => {
    const withoutEndpoint: Env = { ...bucketEnv, BUCKET_ENDPOINT: undefined };
    expect(() => createS3StorageProvider(withoutEndpoint)).toThrow(
      /STORAGE_PROVIDER=s3 requires BUCKET_ENDPOINT/,
    );
  });

  it('builds a client with the bucket credentials and endpoint', async () => {
    const before = createdClients().length;
    const provider = createS3StorageProvider(bucketEnv);
    const created = createdClients();
    expect(created.length).toBe(before + 1);
    const client = created[created.length - 1];
    expect(client?.config).toMatchObject({
      region: 'auto',
      endpoint: 'https://t3.storageapi.dev',
    });
    const credentials = (client?.config as { credentials: unknown }).credentials as {
      accessKeyId: string;
      secretAccessKey: string;
    };
    expect(credentials).toEqual({ accessKeyId: 'key', secretAccessKey: 'secret' });

    await provider.putObject('x', new Uint8Array([9]), 'image/jpeg');
    const input = commandInput(client?.send.mock.calls[0]?.[0]);
    expect(input.Bucket).toBe('bucket');
  });
});
