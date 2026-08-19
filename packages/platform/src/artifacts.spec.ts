/**
 * Signed-URL security tests against the real Postgres + local storage.
 * Verifies: happy path, tampered token rejection, expired token rejection,
 * cross-organization rejection, and that filesystem paths never leak.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LocalStorageDriver } from '@cineflow/storage';
import { Database } from './db.js';
import { ArtifactStore, generateSigningSecret } from './artifacts.js';

const DB_CONFIG = {
  host: process.env.CINEFLOW_PG_HOST ?? '127.0.0.1',
  port: Number(process.env.CINEFLOW_PG_PORT ?? 5434),
  database: process.env.CINEFLOW_PG_DATABASE ?? 'cineflow',
  user: process.env.CINEFLOW_PG_USER ?? 'cineflow_app',
  password: process.env.CINEFLOW_PG_PASSWORD ?? 'cineflow_app_2026',
};

describe('artifact store + signed URLs', () => {
  let db: Database;
  let store: ArtifactStore;
  const stamp = Date.now().toString(36);
  const orgA = `sig-org-a-${stamp}`;
  const orgB = `sig-org-b-${stamp}`;
  const userA = `sig-user-a-${stamp}`;
  const userB = `sig-user-b-${stamp}`;
  const productionId = `sig-prod-${stamp}`;
  const artifactId = `sig-art-${stamp}`;
  const secret = generateSigningSecret();
  const workDir = mkdtempSync(join(tmpdir(), 'cineflow-sig-'));

  beforeAll(async () => {
    db = new Database(DB_CONFIG);
    const storage = new LocalStorageDriver(join(workDir, 'bucket'));
    store = new ArtifactStore(db, storage, { bucket: 'private', signingSecret: secret, baseUrl: 'http://127.0.0.1:8080' });

    // Seed orgs (via repositories path — reuse raw SQL to keep this spec focused).
    const { PostgresRepositories } = await import('./repositories.js');
    const repo = new PostgresRepositories(db);
    await repo.users.create({ schemaVersion: '1.0.0', userId: userA, email: `sa-${stamp}@t.io`, displayName: 'A', accountStatus: 'ACTIVE', createdAt: new Date().toISOString() });
    await repo.users.create({ schemaVersion: '1.0.0', userId: userB, email: `sb-${stamp}@t.io`, displayName: 'B', accountStatus: 'ACTIVE', createdAt: new Date().toISOString() });
    await repo.organizations.create({ schemaVersion: '1.0.0', organizationId: orgA, name: 'Sig A', ownerUserId: userA, createdAt: new Date().toISOString(), status: 'ACTIVE' });
    await repo.organizations.create({ schemaVersion: '1.0.0', organizationId: orgB, name: 'Sig B', ownerUserId: userB, createdAt: new Date().toISOString(), status: 'ACTIVE' });
    await repo.memberships.add({ organizationId: orgA, userId: userA, role: 'OWNER', joinedAt: new Date().toISOString() });
    await repo.memberships.add({ organizationId: orgB, userId: userB, role: 'OWNER', joinedAt: new Date().toISOString() });
    await repo.runs.create({ productionId, organizationId: orgA, channelId: 'ch-sig', projectId: '', topic: 'sig', workflow: 'standard', tenantOwner: orgA });
  });

  afterAll(async () => {
    await db.end();
  });

  it('stores an artifact and returns a working signed URL', async () => {
    const record = await store.save({
      organizationId: orgA, productionId, artifactId,
      artifactType: 'video', format: 'mp4', bytes: new TextEncoder().encode('FAKE-MP4-BYTES'),
      contentType: 'video/mp4', durationMs: 12345, resolution: '1920x1080',
    });
    expect(record.status).toBe('READY');
    expect(record.checksum).toHaveLength(64);
    expect(record.storageKey).toContain('private/org/');
    // Signed URL works and never leaks a filesystem path.
    const signed = await store.signedUrl(orgA, artifactId);
    expect(signed).toBeDefined();
    expect(signed!.url).toContain('/v1/artifacts/signed?token=');
    expect(signed!.url).not.toContain('/home/');
    expect(signed!.url).not.toContain('/tmp/');
    expect(signed!.url).not.toContain(secret);
    // Resolve the token → bytes round trip.
    const token = new URL(signed!.url).searchParams.get('token')!;
    const resolved = await store.resolveSignedToken(token);
    expect(resolved).toBeDefined();
    expect(new TextDecoder().decode(resolved!.bytes)).toBe('FAKE-MP4-BYTES');
  });

  it('rejects a tampered token', async () => {
    const signed = await store.signedUrl(orgA, artifactId);
    const token = new URL(signed!.url).searchParams.get('token')!;
    const tampered = token.slice(0, -4) + 'AAAA'; // corrupt the HMAC
    const resolved = await store.resolveSignedToken(tampered);
    expect(resolved).toBeUndefined();
  });

  it('rejects an expired token', async () => {
    const signed = await store.signedUrl(orgA, artifactId, 1); // 1ms TTL
    const token = new URL(signed!.url).searchParams.get('token')!;
    await new Promise((r) => setTimeout(r, 20));
    const resolved = await store.resolveSignedToken(token);
    expect(resolved).toBeUndefined();
  });

  it('rejects cross-organization access', async () => {
    // Org B cannot even see org A's artifact metadata.
    const bRecord = await store.get(orgB, artifactId);
    expect(bRecord).toBeUndefined();
    // Org B cannot get a signed URL for org A's artifact.
    const bSigned = await store.signedUrl(orgB, artifactId);
    expect(bSigned).toBeUndefined();
  });
});
