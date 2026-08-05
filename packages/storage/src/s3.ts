import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
  type S3ClientConfig,
} from '@aws-sdk/client-s3';
import { assertSafeKey, assertSafePrefix, type PutOptions, type StorageDriver, type StoredObject } from './types.js';

/**
 * S3-compatible storage driver. Works against AWS S3 and any S3-compatible
 * endpoint. The client is injected so tests can substitute a mock and never
 * touch the network.
 */
export class S3StorageDriver implements StorageDriver {
  name: 's3' | 'r2';
  private readonly client: S3Client;
  private readonly bucket: string;
  private readonly prefix: string;

  constructor(bucket: string, config: S3ClientConfig & { keyPrefix?: string }, client?: S3Client) {
    this.name = 's3';
    this.bucket = bucket;
    this.prefix = config.keyPrefix ?? '';
    this.client = client ?? new S3Client(config);
  }

  /** Only used by R2StorageDriver to relabel itself after super(). */
  protected setDriverName(name: 's3' | 'r2'): void {
    this.name = name;
  }

  private fullKey(key: string): string {
    assertSafeKey(key);
    return this.prefix ? `${this.prefix}/${key}` : key;
  }

  async put(key: string, body: Uint8Array, options?: PutOptions): Promise<void> {
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: this.fullKey(key),
        Body: body,
        ContentType: options?.contentType,
      }),
    );
  }

  async get(key: string): Promise<Uint8Array | null> {
    try {
      const response = await this.client.send(
        new GetObjectCommand({ Bucket: this.bucket, Key: this.fullKey(key) }),
      );
      if (response.Body === undefined) return null;
      const bytes = await response.Body.transformToByteArray();
      return bytes;
    } catch (error) {
      if ((error as { name?: string }).name === 'NotFound') return null;
      throw error;
    }
  }

  async delete(key: string): Promise<boolean> {
    if (!(await this.exists(key))) return false;
    await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: this.fullKey(key) }));
    return true;
  }

  async exists(key: string): Promise<boolean> {
    try {
      await this.client.send(new HeadObjectCommand({ Bucket: this.bucket, Key: this.fullKey(key) }));
      return true;
    } catch (error) {
      if ((error as { name?: string }).name === 'NotFound') return false;
      throw error;
    }
  }

  async list(prefix: string): Promise<StoredObject[]> {
    assertSafePrefix(prefix);
    const full = this.prefix ? `${this.prefix}/${prefix}` : prefix;
    const objects: StoredObject[] = [];
    let continuationToken: string | undefined;
    do {
      const response = await this.client.send(
        new ListObjectsV2Command({
          Bucket: this.bucket,
          Prefix: full,
          ContinuationToken: continuationToken,
        }),
      );
      for (const entry of response.Contents ?? []) {
        if (entry.Key === undefined) continue;
        objects.push({
          key: this.prefix ? entry.Key.slice(this.prefix.length + 1) : entry.Key,
          size: entry.Size ?? 0,
          lastModified: entry.LastModified ?? new Date(0),
        });
      }
      continuationToken = response.IsTruncated ? response.NextContinuationToken : undefined;
    } while (continuationToken !== undefined);
    return objects.sort((a, b) => a.key.localeCompare(b.key));
  }

  async stat(key: string): Promise<StoredObject | null> {
    try {
      const head = await this.client.send(
        new HeadObjectCommand({ Bucket: this.bucket, Key: this.fullKey(key) }),
      );
      return {
        key,
        size: head.ContentLength ?? 0,
        contentType: head.ContentType,
        lastModified: head.LastModified ?? new Date(0),
      };
    } catch (error) {
      if ((error as { name?: string }).name === 'NotFound') return null;
      throw error;
    }
  }
}
