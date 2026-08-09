import { createHash, randomBytes } from 'node:crypto';
import type { StorageDriver } from '@cineflow/storage';
import type { ArtifactRecord, ArtifactType } from '@cineflow/shared';
import { artifactRecordSchema } from '@cineflow/shared';

/**
 * Artifact delivery (Agent + Web access). Artifacts are referenced by id,
 * never by filesystem path. Ownership is enforced by organization and
 * production. Download URLs are signed with a hash and expire, so a leaked
 * URL is time-boxed. LocalStorage is the default; ObjectStorage slots into
 * the same ArtifactStorage interface later.
 */

export interface ArtifactStorage {
  /** Persist bytes under an artifact id; returns the record. Validation fields
   * are filled in later by updateValidation, never at store time. */
  store(record: Omit<ArtifactRecord, 'downloadUrl' | 'expiresAt' | 'validated' | 'sha256' | 'validation'>, bytes: Uint8Array): Promise<ArtifactRecord>;
  /** Fetch bytes for an artifact owned by the organization. */
  read(organizationId: string, artifactId: string): Promise<{ record: ArtifactRecord; bytes: Uint8Array }>;
  get(organizationId: string, artifactId: string): Promise<ArtifactRecord | undefined>;
  listForProduction(organizationId: string, productionId: string): Promise<ArtifactRecord[]>;
  /** Signed, expiring download URL. The raw key never leaves the server. */
  signDownloadUrl(organizationId: string, artifactId: string, ttlMs?: number): Promise<{ url: string; expiresAt: string }>;
  /** Validate a signed URL token; returns the artifact when valid. */
  resolveSignedToken(organizationId: string, artifactId: string, token: string): Promise<ArtifactRecord | undefined>;
  /** Persist deterministic validation results on the artifact record. */
  updateValidation(organizationId: string, artifactId: string, validated: boolean, sha256: string, validation: Record<string, unknown>): Promise<ArtifactRecord>;
}

export class LocalArtifactStorage implements ArtifactStorage {
  private readonly records = new Map<string, ArtifactRecord>();

  constructor(
    private readonly driver: StorageDriver,
    private readonly signer: { secret: string; baseUrl: string },
  ) {}

  private key(organizationId: string, artifactId: string): string {
    return `${organizationId}/${artifactId}`;
  }

  private sign(organizationId: string, artifactId: string, expiresAt: string): string {
    return createHash('sha256').update(`${organizationId}:${artifactId}:${expiresAt}:${this.signer.secret}`).digest('hex').slice(0, 32);
  }

  async store(record: Omit<ArtifactRecord, 'downloadUrl' | 'expiresAt' | 'validated' | 'sha256' | 'validation'>, bytes: Uint8Array): Promise<ArtifactRecord> {
    const parsed = artifactRecordSchema.parse({ ...record, downloadUrl: undefined, expiresAt: undefined });
    await this.driver.put(`artifacts/${this.key(parsed.organizationId, parsed.artifactId)}`, bytes);
    this.records.set(this.key(parsed.organizationId, parsed.artifactId), structuredClone(parsed));
    return structuredClone(parsed);
  }

  async read(organizationId: string, artifactId: string): Promise<{ record: ArtifactRecord; bytes: Uint8Array }> {
    const record = await this.get(organizationId, artifactId);
    if (!record) throw new Error(`artifact ${artifactId} not found in organization ${organizationId}`);
    const bytes = await this.driver.get(`artifacts/${this.key(organizationId, artifactId)}`);
    if (!bytes) throw new Error(`artifact bytes missing for ${artifactId}`);
    return { record, bytes };
  }

  async get(organizationId: string, artifactId: string): Promise<ArtifactRecord | undefined> {
    const record = this.records.get(this.key(organizationId, artifactId));
    return record ? structuredClone(record) : undefined;
  }

  async listForProduction(organizationId: string, productionId: string): Promise<ArtifactRecord[]> {
    return [...this.records.values()]
      .filter((record) => record.organizationId === organizationId && record.productionId === productionId)
      .map((record) => structuredClone(record));
  }

  async signDownloadUrl(organizationId: string, artifactId: string, ttlMs = 60 * 60 * 1000): Promise<{ url: string; expiresAt: string }> {
    const record = await this.get(organizationId, artifactId);
    if (!record) throw new Error(`artifact ${artifactId} not found in organization ${organizationId}`);
    const expiresAt = new Date(Date.now() + ttlMs).toISOString();
    const token = this.sign(organizationId, artifactId, expiresAt);
    // Organization id is part of the signed path so the server can resolve the
    // token without iterating tenants; the token itself authorizes access.
    const url = `${this.signer.baseUrl}/v1/artifacts/${encodeURIComponent(organizationId)}/${artifactId}/download?expires=${encodeURIComponent(expiresAt)}&token=${token}`;
    const updated = artifactRecordSchema.parse({ ...record, downloadUrl: url, expiresAt });
    this.records.set(this.key(organizationId, artifactId), updated);
    return { url, expiresAt };
  }

  async resolveSignedToken(organizationId: string, artifactId: string, token: string): Promise<ArtifactRecord | undefined> {
    const record = await this.get(organizationId, artifactId);
    if (!record || !record.expiresAt) return undefined;
    if (new Date(record.expiresAt) < new Date()) return undefined;
    const expected = this.sign(organizationId, artifactId, record.expiresAt);
    if (token !== expected) return undefined;
    return record;
  }

  async updateValidation(organizationId: string, artifactId: string, validated: boolean, sha256: string, validation: Record<string, unknown>): Promise<ArtifactRecord> {
    const record = await this.get(organizationId, artifactId);
    if (!record) throw new Error(`artifact ${artifactId} not found in organization ${organizationId}`);
    const updated = artifactRecordSchema.parse({ ...record, validated, sha256, validation });
    this.records.set(this.key(organizationId, artifactId), updated);
    return structuredClone(updated);
  }
}

/** Ownership helper: artifact ids are opaque, random and never guessable. */
export function newArtifactId(productionId: string, type: ArtifactType): string {
  return `art_${productionId}_${type.toLowerCase()}_${randomBytes(6).toString('hex')}`;
}
