/**
 * Persistent artifact store + signed URL delivery.
 *
 * Artifact metadata lives in the tenant-scoped `artifacts` table (RLS
 * enforced); the bytes live in a private storage bucket (local driver in
 * dev, Supabase Storage in production). Signed URLs are HMAC-SHA256 tokens
 * bound to (organizationId, artifactId, expiresAt) — they reject tampering,
 * expiry, and cross-organization use. Filesystem paths are NEVER returned.
 */
import { createHmac, createHash, randomBytes } from 'node:crypto';
import type { StorageDriver } from '@cineflow/storage';
import { Database } from './db.js';

export interface ArtifactRecord {
  organizationId: string;
  productionId: string;
  artifactId: string;
  artifactType: 'video' | 'captions' | 'thumbnail' | 'qa_report' | 'editorial_report' | 'metadata';
  format: string;
  storageKey: string;
  sizeBytes: number;
  durationMs?: number;
  resolution?: string;
  status: 'READY' | 'PENDING' | 'FAILED';
  checksum?: string;
  createdAt: string;
}

export interface SignedUrl {
  url: string;
  expiresAt: string;
}

export interface ArtifactStoreOptions {
  /** Private bucket root; keys are org-scoped (`org/<id>/<production>/<artifact>`). */
  bucket: string;
  /** HMAC secret for signed URLs. NEVER exposed to clients. */
  signingSecret: string;
  /** Default signed URL TTL. */
  defaultTtlMs?: number;
  /** Base URL the signed URL points at (the API server). */
  baseUrl: string;
}

const SIGNED_URL_PREFIX = '/v1/artifacts/signed';

export class ArtifactStore {
  constructor(
    private readonly db: Database,
    private readonly storage: StorageDriver,
    private readonly options: ArtifactStoreOptions,
  ) {}

  private keyFor(record: Pick<ArtifactRecord, 'organizationId' | 'productionId' | 'artifactId'>): string {
    return `${this.options.bucket}/org/${record.organizationId}/${record.productionId}/${record.artifactId}`;
  }

  /** Store artifact bytes + metadata. Bytes go to the private bucket. */
  async save(
    input: {
      organizationId: string; productionId: string; artifactId: string;
      artifactType: ArtifactRecord['artifactType']; format?: string;
      bytes: Uint8Array; contentType?: string; durationMs?: number; resolution?: string;
    },
  ): Promise<ArtifactRecord> {
    const checksum = createHash('sha256').update(Buffer.from(input.bytes)).digest('hex');
    const storageKey = this.keyFor(input);
    await this.storage.put(storageKey, input.bytes, { contentType: input.contentType ?? 'application/octet-stream' });
    const record: ArtifactRecord = {
      organizationId: input.organizationId,
      productionId: input.productionId,
      artifactId: input.artifactId,
      artifactType: input.artifactType,
      format: input.format ?? 'mp4',
      storageKey,
      sizeBytes: input.bytes.length,
      durationMs: input.durationMs,
      resolution: input.resolution,
      status: 'READY',
      checksum,
      createdAt: new Date().toISOString(),
    };
    await this.db.tx({ organizationId: input.organizationId }, (q) =>
      q`
        INSERT INTO artifacts (organization_id, production_id, artifact_id, artifact_type, format, storage_key, size_bytes, duration_ms, resolution, status, checksum)
        VALUES (${record.organizationId}, ${record.productionId}, ${record.artifactId}, ${record.artifactType},
                ${record.format}, ${record.storageKey}, ${record.sizeBytes}, ${record.durationMs ?? null},
                ${record.resolution ?? null}, ${record.status}, ${record.checksum ?? null})
      `);
    return record;
  }

  /** Fetch metadata (RLS-scoped by the transaction context). */
  async get(organizationId: string, artifactId: string): Promise<ArtifactRecord | undefined> {
    return await this.db.tx({ organizationId }, async (q) => {
      const rows = await q<Array<Record<string, unknown>>>`
        SELECT organization_id, production_id, artifact_id, artifact_type, format, storage_key, size_bytes,
               duration_ms, resolution, status, checksum, created_at
        FROM artifacts WHERE organization_id = ${organizationId} AND artifact_id = ${artifactId}`;
      if (!rows[0]) return undefined;
      const r = rows[0];
      return {
        organizationId: r.organization_id as string,
        productionId: r.production_id as string,
        artifactId: r.artifact_id as string,
        artifactType: r.artifact_type as ArtifactRecord['artifactType'],
        format: r.format as string,
        storageKey: r.storage_key as string,
        sizeBytes: Number(r.size_bytes ?? 0),
        durationMs: r.duration_ms == null ? undefined : Number(r.duration_ms),
        resolution: (r.resolution as string | null) ?? undefined,
        status: r.status as ArtifactRecord['status'],
        checksum: (r.checksum as string | null) ?? undefined,
        createdAt: (r.created_at as Date).toISOString(),
      } as ArtifactRecord;
    });
  }

  /** List artifacts for a production (RLS-scoped). */
  async listForProduction(organizationId: string, productionId: string): Promise<ArtifactRecord[]> {
    return await this.db.tx({ organizationId }, async (q) => {
      const rows = await q<Array<Record<string, unknown>>>`
        SELECT organization_id, production_id, artifact_id, artifact_type, format, storage_key, size_bytes,
               duration_ms, resolution, status, checksum, created_at
        FROM artifacts WHERE organization_id = ${organizationId} AND production_id = ${productionId}
        ORDER BY created_at`;
      return rows.map((r) => ({
        organizationId: r.organization_id as string,
        productionId: r.production_id as string,
        artifactId: r.artifact_id as string,
        artifactType: r.artifact_type as ArtifactRecord['artifactType'],
        format: r.format as string,
        storageKey: r.storage_key as string,
        sizeBytes: Number(r.size_bytes ?? 0),
        durationMs: r.duration_ms == null ? undefined : Number(r.duration_ms),
        resolution: (r.resolution as string | null) ?? undefined,
        status: r.status as ArtifactRecord['status'],
        checksum: (r.checksum as string | null) ?? undefined,
        createdAt: (r.created_at as Date).toISOString(),
      } as ArtifactRecord));
    });
  }

  /** Signed URL: HMAC(token) bound to org + artifact + expiry. */
  async signedUrl(organizationId: string, artifactId: string, ttlMs?: number): Promise<SignedUrl | undefined> {
    const record = await this.get(organizationId, artifactId);
    if (!record || record.status !== 'READY') return undefined;
    const expiresAt = Date.now() + (ttlMs ?? this.options.defaultTtlMs ?? 15 * 60 * 1000);
    const token = this.sign({ organizationId, artifactId, expiresAt });
    return {
      url: `${this.options.baseUrl}${SIGNED_URL_PREFIX}?token=${encodeURIComponent(token)}`,
      expiresAt: new Date(expiresAt).toISOString(),
    };
  }

  /** Validate a signed URL token and return the artifact bytes if authorized. */
  async resolveSignedToken(token: string): Promise<{ record: ArtifactRecord; bytes: Uint8Array } | undefined> {
    // Token format: base64url(JSON payload) + '.' + base64url(HMAC).
    const dot = token.lastIndexOf('.');
    if (dot <= 0) return undefined;
    const bodyPart = token.slice(0, dot);
    const macPart = token.slice(dot + 1);
    let payload: { organizationId: string; artifactId: string; expiresAt: number };
    try {
      const decoded = JSON.parse(Buffer.from(bodyPart, 'base64url').toString('utf8'));
      payload = { organizationId: decoded.organizationId, artifactId: decoded.artifactId, expiresAt: Number(decoded.expiresAt) };
      if (!payload.organizationId || !payload.artifactId || !Number.isFinite(payload.expiresAt)) return undefined;
    } catch {
      return undefined; // tampered token
    }
    // Expiry check — reject expired tokens.
    if (payload.expiresAt < Date.now()) return undefined;
    // Tamper check — recompute the HMAC; mismatch means the token was modified.
    const expectedMac = this.macFor(JSON.stringify(payload));
    if (!timingSafeEqual(expectedMac, macPart)) return undefined;
    // Ownership — the token's org must own the artifact (RLS would also block).
    const record = await this.get(payload.organizationId, payload.artifactId);
    if (!record) return undefined;
    const bytes = await this.storage.get(record.storageKey);
    if (!bytes) return undefined;
    return { record, bytes };
  }

  /** Read artifact bytes for an already-authorized caller (web download path). */
  async readBytes(organizationId: string, artifactId: string): Promise<Uint8Array | undefined> {
    const record = await this.get(organizationId, artifactId);
    if (!record) return undefined;
    const bytes = await this.storage.get(record.storageKey);
    return bytes ?? undefined;
  }

  private sign(payload: { organizationId: string; artifactId: string; expiresAt: number }): string {
    const body = JSON.stringify(payload);
    return Buffer.from(body).toString('base64url') + '.' + this.macFor(body);
  }

  private macFor(body: string): string {
    return createHmac('sha256', this.options.signingSecret).update(body).digest('base64url');
  }
}

function timingSafeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return createHmac('sha256', 'compare').update(bufA).digest().equals(createHmac('sha256', 'compare').update(bufB).digest());
}

/** Generate a new HMAC signing secret (server-side only). */
export function generateSigningSecret(): string {
  return randomBytes(32).toString('hex');
}
