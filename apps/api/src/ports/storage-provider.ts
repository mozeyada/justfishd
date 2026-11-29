// S3-compatible object storage behind an interface (TECH-DESIGN §9). The real
// adapter targets Railway Bucket; TB.4 runs against the in-memory fake.
export interface StorageProviderPort {
  putObject(key: string, bytes: Uint8Array, mime: string): Promise<void>;
  signedGetUrl(key: string, ttlSeconds: number): Promise<string>;
  delete(key: string): Promise<void>;
}
