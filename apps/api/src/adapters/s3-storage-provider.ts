import { createHash } from 'node:crypto';

import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  type HeadObjectCommandOutput,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

import type { Env } from '../env.js';
import type { StorageProviderPort, StoredObjectMetadata } from '../ports/storage-provider.js';

export const CHECKSUM_METADATA_KEY = 'checksum';

type Signer = (
  client: S3Client,
  command: GetObjectCommand,
  options: { expiresIn: number },
) => Promise<string>;

function isNotFound(error: unknown): boolean {
  return error instanceof Error && error.name === 'NotFound';
}

// B-01: Railway Bucket adapter (TECH-DESIGN §9, V-BUCKET). The bucket is fully
// S3-compatible; requests use the SDK's default virtual-hosted style and only
// the base endpoint from the bucket's Credentials tab. The sha256 checksum
// computed at upload is stored as object metadata so headObject can echo it
// (A-10: the document record route must verify the object exists before
// recording). Signed URLs keep the bucket private.
export class S3StorageProvider implements StorageProviderPort {
  constructor(
    private readonly client: S3Client,
    private readonly bucket: string,
    private readonly sign: Signer = getSignedUrl,
  ) {}

  async putObject(key: string, bytes: Uint8Array, mime: string): Promise<void> {
    const checksum = createHash('sha256').update(bytes).digest('hex');
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: bytes,
        ContentType: mime,
        Metadata: { [CHECKSUM_METADATA_KEY]: checksum },
      }),
    );
  }

  signedGetUrl(key: string, ttlSeconds: number): Promise<string> {
    return this.sign(this.client, new GetObjectCommand({ Bucket: this.bucket, Key: key }), {
      expiresIn: ttlSeconds,
    });
  }

  async delete(key: string): Promise<void> {
    await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }));
  }

  async headObject(key: string): Promise<StoredObjectMetadata | undefined> {
    let head: HeadObjectCommandOutput;
    try {
      head = await this.client.send(new HeadObjectCommand({ Bucket: this.bucket, Key: key }));
    } catch (error: unknown) {
      if (isNotFound(error)) {
        return undefined;
      }
      throw error;
    }
    const checksum = head.Metadata?.[CHECKSUM_METADATA_KEY];
    if (
      head.ContentType === undefined ||
      head.ContentLength === undefined ||
      checksum === undefined
    ) {
      // An object missing the metadata set at putObject cannot be verified —
      // fail closed rather than trusting a foreign object (A-10).
      return undefined;
    }
    return { mime: head.ContentType, sizeBytes: head.ContentLength, checksum };
  }
}

export function createS3StorageProvider(env: Env): S3StorageProvider {
  const endpoint = env.BUCKET_ENDPOINT;
  const region = env.BUCKET_REGION;
  const bucket = env.BUCKET_NAME;
  const accessKeyId = env.BUCKET_ACCESS_KEY_ID;
  const secretAccessKey = env.BUCKET_SECRET_ACCESS_KEY;
  if (
    endpoint === undefined ||
    region === undefined ||
    bucket === undefined ||
    accessKeyId === undefined ||
    secretAccessKey === undefined
  ) {
    throw new Error(
      'STORAGE_PROVIDER=s3 requires BUCKET_ENDPOINT, BUCKET_REGION, BUCKET_NAME, BUCKET_ACCESS_KEY_ID and BUCKET_SECRET_ACCESS_KEY',
    );
  }
  const client = new S3Client({
    region,
    endpoint,
    credentials: { accessKeyId, secretAccessKey },
  });
  return new S3StorageProvider(client, bucket);
}
