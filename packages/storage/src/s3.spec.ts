import type { S3Client } from '@aws-sdk/client-s3';
import { describe, expect, it } from 'vitest';
import { S3StorageDriver } from './s3.js';

/**
 * Minimal in-memory S3 fake. Handles the four command shapes the driver
 * sends. Command instances expose their input via .input.
 */
class FakeS3 {
  readonly objects = new Map<string, { body: Uint8Array; contentType?: string }>();

  async send(command: { constructor: { name: string }; input: Record<string, unknown> }) {
    const input = command.input as {
      Bucket: string;
      Key: string;
      Body?: Uint8Array;
      ContentType?: string;
      Prefix?: string;
      ContinuationToken?: string;
    };
    switch (command.constructor.name) {
      case 'PutObjectCommand': {
        this.objects.set(input.Key, {
          body: input.Body ?? new Uint8Array(),
          contentType: input.ContentType,
        });
        return {};
      }
      case 'GetObjectCommand': {
        const entry = this.objects.get(input.Key);
        if (!entry) throw Object.assign(new Error('not found'), { name: 'NotFound' });
        return {
          Body: {
            transformToByteArray: async () => entry.body,
          },
        };
      }
      case 'HeadObjectCommand': {
        const entry = this.objects.get(input.Key);
        if (!entry) throw Object.assign(new Error('not found'), { name: 'NotFound' });
        return { ContentLength: entry.body.length, ContentType: entry.contentType };
      }
      case 'DeleteObjectCommand': {
        this.objects.delete(input.Key);
        return {};
      }
      case 'ListObjectsV2Command': {
        const prefix = input.Prefix ?? '';
        const keys = [...this.objects.keys()].filter((k) => k.startsWith(prefix)).sort();
        return {
          Contents: keys.map((key) => {
            const entry = this.objects.get(key)!;
            return { Key: key, Size: entry.body.length, LastModified: new Date() };
          }),
          IsTruncated: false,
        };
      }
      default:
        throw new Error(`unexpected command ${command.constructor.name}`);
    }
  }
}

function makeDriver(keyPrefix?: string): { driver: S3StorageDriver; fake: FakeS3 } {
  const fake = new FakeS3();
  const driver = new S3StorageDriver(
    'bucket',
    { region: 'us-east-1', keyPrefix },
    fake as unknown as S3Client,
  );
  return { driver, fake };
}

describe('S3StorageDriver', () => {
  it('round-trips put and get', async () => {
    const { driver } = makeDriver();
    await driver.put('k.txt', new TextEncoder().encode('hi'));
    const body = await driver.get('k.txt');
    expect(new TextDecoder().decode(body)).toBe('hi');
  });

  it('returns null for missing keys', async () => {
    const { driver } = makeDriver();
    expect(await driver.get('missing')).toBeNull();
    expect(await driver.exists('missing')).toBe(false);
  });

  it('delete reports true only when present', async () => {
    const { driver } = makeDriver();
    await driver.put('k', new Uint8Array([1]));
    expect(await driver.delete('k')).toBe(true);
    expect(await driver.delete('k')).toBe(false);
  });

  it('applies key prefix when configured', async () => {
    const { driver, fake } = makeDriver('assets');
    await driver.put('v1.mp4', new Uint8Array([1, 2]));
    expect(fake.objects.has('assets/v1.mp4')).toBe(true);
    const listed = await driver.list('');
    expect(listed.map((o) => o.key)).toEqual(['v1.mp4']);
  });

  it('stat returns null for missing objects', async () => {
    const { driver } = makeDriver();
    expect(await driver.stat('nope')).toBeNull();
  });
});
