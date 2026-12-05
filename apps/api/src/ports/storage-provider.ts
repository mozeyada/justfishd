// S3-compatible object storage behind an interface (TECH-DESIGN §9). The real
// adapter targets Railway Bucket; TB.4 runs against the in-memory fake.
export interface StoredObjectMetadata {
  mime: string;
  sizeBytes: number;
  checksum: string;
}

export interface StorageProviderPort {
  putObject(key: string, bytes: Uint8Array, mime: string): Promise<void>;
  signedGetUrl(key: string, ttlSeconds: number): Promise<string>;
  delete(key: string): Promise<void>;
  // Metadata of a previously stored object (A-10: the document record route
  // must verify the object exists before recording). The checksum is the
  // sha256 hex computed at upload; the real S3 adapter stores it as object
  // metadata at putObject time so head can echo it.
  headObject(key: string): Promise<StoredObjectMetadata | undefined>;
}
