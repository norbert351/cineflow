import { describe, expect, it } from 'vitest';
import type { StorageDriver, StoredObject } from '@cineflow/storage';
import { LocalArtifactStorage, newArtifactId } from './artifacts.js';

const iso = '2026-08-01T10:00:00Z';

class MemoryDriver implements StorageDriver {
  readonly name = 'local' as const;
  readonly objects = new Map<string, Uint8Array>();
  async put(key: string, body: Uint8Array): Promise<void> { this.objects.set(key, body); }
  async get(key: string): Promise<Uint8Array | null> { return this.objects.get(key) ?? null; }
  async delete(key: string): Promise<boolean> { return this.objects.delete(key); }
  async exists(key: string): Promise<boolean> { return this.objects.has(key); }
  async list(prefix: string): Promise<StoredObject[]> { return [...this.objects.keys()].filter((key) => key.startsWith(prefix)).map((key) => ({ key, size: this.objects.get(key)!.byteLength, lastModified: new Date() })); }
  async stat(key: string): Promise<StoredObject | null> { const body = this.objects.get(key); return body ? { key, size: body.byteLength, lastModified: new Date() } : null; }
}

function storage() {
  const driver = new MemoryDriver();
  const artifacts = new LocalArtifactStorage(driver, { secret: 'test-secret', baseUrl: 'https://cineflow.test' });
  return { driver, artifacts };
}

async function store(artifacts: LocalArtifactStorage, organizationId: string, productionId: string, artifactId: string, type: 'VIDEO' | 'THUMBNAIL' = 'VIDEO') {
  return artifacts.store({ schemaVersion: '1.0.0', artifactId, organizationId, productionId, channelId: 'c1', type, mimeType: 'video/mp4', sizeBytes: 10, createdAt: iso }, new Uint8Array([1, 2, 3]));
}

describe('artifacts', () => {
  it('stores and reads artifacts by id', async () => {
    const { artifacts } = storage();
    await store(artifacts, 'org1', 'pr1', 'art1');
    const { record, bytes } = await artifacts.read('org1', 'art1');
    expect(record.productionId).toBe('pr1');
    expect(bytes.length).toBe(3);
  });

  it('enforces artifact ownership across organizations', async () => {
    const { artifacts } = storage();
    await store(artifacts, 'org1', 'pr1', 'art1');
    await expect(artifacts.read('org2', 'art1')).rejects.toThrow(/not found/);
    expect(await artifacts.get('org2', 'art1')).toBeUndefined();
    expect((await artifacts.listForProduction('org2', 'pr1')).length).toBe(0);
  });

  it('signs expiring download URLs that reject tampering', async () => {
    const { artifacts } = storage();
    await store(artifacts, 'org1', 'pr1', 'art1');
    const { url, expiresAt } = await artifacts.signDownloadUrl('org1', 'art1');
    expect(url).toContain('/v1/artifacts/org1/art1/download');
    const token = new URL(url).searchParams.get('token')!;
    expect(await artifacts.resolveSignedToken('org1', 'art1', token)).toBeDefined();
    expect(await artifacts.resolveSignedToken('org1', 'art1', 'forged')).toBeUndefined();
    expect(await artifacts.resolveSignedToken('org2', 'art1', token)).toBeUndefined();
    // Expired tokens are rejected.
    const record = await artifacts.get('org1', 'art1');
    const past = { ...record!, expiresAt: '2020-01-01T00:00:00Z' };
    artifacts['records'].set('org1/art1', past);
    expect(await artifacts.resolveSignedToken('org1', 'art1', token)).toBeUndefined();
    expect(expiresAt > iso).toBe(true);
  });

  it('never exposes filesystem paths', async () => {
    const { artifacts } = storage();
    await store(artifacts, 'org1', 'pr1', 'art1');
    const listed = await artifacts.listForProduction('org1', 'pr1');
    expect(JSON.stringify(listed)).not.toMatch(/\/home\/|\/mnt\/|\.mp4$/);
    expect(newArtifactId('pr1', 'VIDEO')).toMatch(/^art_pr1_video_/);
  });
});
