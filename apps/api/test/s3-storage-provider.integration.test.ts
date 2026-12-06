import { config as loadDotenv } from 'dotenv';
import { createHash, randomUUID } from 'node:crypto';
import { resolve } from 'node:path';

import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import {
  createS3StorageProvider,
  type S3StorageProvider,
} from '../src/adapters/s3-storage-provider.js';
import { loadEnv } from '../src/env.js';

loadDotenv({ path: resolve(import.meta.dirname, '../../../.env') });

const BUCKET_VARIABLES = [
  'BUCKET_ENDPOINT',
  'BUCKET_REGION',
  'BUCKET_NAME',
  'BUCKET_ACCESS_KEY_ID',
  'BUCKET_SECRET_ACCESS_KEY',
] as const;

const hasBucket = BUCKET_VARIABLES.every((key) => process.env[key] !== undefined);

const describeWithBucket = hasBucket ? describe : describe.skip;

// Real-bucket round trip against the Railway Bucket (B-01): runs only when the
// five BUCKET_* variables are present in the local .env. Never runs in CI.
// Note: the factory body runs even when the suite is skipped (vitest 5
// evaluates skipped factories), so the provider is built in beforeAll, which
// skipped suites never reach.
describeWithBucket('S3StorageProvider against the real bucket', () => {
  const keys: string[] = [];
  let provider: S3StorageProvider;

  beforeAll(() => {
    provider = createS3StorageProvider(loadEnv(process.env));
  });

  afterEach(async () => {
    for (const key of keys.splice(0)) {
      await provider.delete(key);
    }
  });

  it('round-trips an object: put, head, signed fetch, delete', async () => {
    const key = `justfishd-test/${randomUUID()}.bin`;
    keys.push(key);
    const bytes = new Uint8Array([0, 1, 2, 3, 250, 251, 252]);

    await provider.putObject(key, bytes, 'application/octet-stream');

    const head = await provider.headObject(key);
    expect(head).toEqual({
      mime: 'application/octet-stream',
      sizeBytes: bytes.byteLength,
      checksum: createHash('sha256').update(bytes).digest('hex'),
    });

    const url = await provider.signedGetUrl(key, 900);
    const response = await fetch(url);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('application/octet-stream');
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(bytes);

    await provider.delete(key);
    keys.splice(keys.indexOf(key), 1);
    await expect(provider.headObject(key)).resolves.toBeUndefined();
  });
});
