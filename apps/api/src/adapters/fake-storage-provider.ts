import type { StorageProviderPort } from '../ports/storage-provider.js';

export interface FakeStoredObject {
  bytes: Uint8Array;
  mime: string;
}

// TB.4 stand-in for the Railway Bucket (TECH-DESIGN §9): keeps objects in
// memory so tests can assert uploads and serving without a real bucket.
// Replaced by the S3 adapter with TB.7 (private bucket, signed URLs).
export class FakeStorageProvider implements StorageProviderPort {
  readonly objects = new Map<string, FakeStoredObject>();

  putObject(key: string, bytes: Uint8Array, mime: string): Promise<void> {
    this.objects.set(key, { bytes: new Uint8Array(bytes), mime });
    return Promise.resolve();
  }

  signedGetUrl(key: string, ttlSeconds: number): Promise<string> {
    return Promise.resolve(`https://storage.invalid/${key}?ttl=${ttlSeconds}`);
  }

  delete(key: string): Promise<void> {
    this.objects.delete(key);
    return Promise.resolve();
  }
}
