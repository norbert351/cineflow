import { createHash, randomUUID } from 'node:crypto';
import type { StorageDriver } from '@cineflow/storage';
import type { Database } from './db.js';

export interface ProjectAssetInput {
  organizationId: string;
  projectId: string;
  createdBy: string;
  provider: string;
  providerAssetId: string;
  sourceUrl: string;
  assetType: 'image' | 'video';
  mimeType?: string;
  width?: number;
  height?: number;
  durationMs?: number;
  maxBytes?: number;
}

export interface ProjectAssetRecord {
  organizationId: string;
  projectId: string;
  assetId: string;
  assetType: 'image' | 'video';
  provider: string;
  providerAssetId: string;
  storageKey: string;
  mimeType: string;
  sizeBytes: number;
  checksum: string;
  width?: number;
  height?: number;
  durationMs?: number;
  createdAt: string;
}

function digest(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

export function validateAssetSourceUrl(source: string, allowedHosts: string[]): URL {
  let url: URL;
  try { url = new URL(source); } catch { throw new Error('asset source URL is invalid'); }
  if (url.protocol !== 'https:' || url.username || url.password || (url.port && url.port !== '443')) {
    throw new Error('asset source must be an HTTPS URL without credentials or a custom port');
  }
  const host = url.hostname.toLowerCase();
  const allowed = allowedHosts.some((entry) => {
    const suffix = entry.trim().toLowerCase().replace(/^\./, '');
    return suffix.length > 0 && (host === suffix || host.endsWith('.' + suffix));
  });
  if (!allowed) throw new Error('asset source host is not on the configured provider allowlist');
  return url;
}

/** Tenant-scoped catalog and bounded remote ingestion for generated media. */
export class ProjectAssetStore {
  constructor(
    private readonly db: Database,
    private readonly storage: StorageDriver,
    private readonly options: { allowedHosts: string[]; defaultMaxImageBytes?: number; defaultMaxVideoBytes?: number },
  ) {
    if (!options.allowedHosts.length) throw new Error('CINEFLOW_ASSET_SOURCE_HOSTS must contain approved provider hosts');
  }

  async ingestRemote(input: ProjectAssetInput): Promise<ProjectAssetRecord> {
    const source = validateAssetSourceUrl(input.sourceUrl, this.options.allowedHosts);
    if (!input.organizationId || !input.projectId || !input.createdBy || !input.provider || !input.providerAssetId) {
      throw new Error('asset ownership and provider identity fields are required');
    }

    const safeProviderAssetId = digest(input.providerAssetId);
    const identity = digest([input.organizationId, input.provider, safeProviderAssetId].join(':'));
    const assetId = 'ast_' + identity.slice(0, 32);
    const storageKey = `generated/${digest(input.organizationId).slice(0, 20)}/${digest(input.projectId).slice(0, 20)}/${assetId}-${randomUUID()}`;
    const existing = await this.db.tx({ organizationId: input.organizationId }, async (q) => {
      const rows = await q`
        SELECT organization_id, project_id, asset_id, asset_type, provider, provider_asset_id,
               storage_key, mime_type, size_bytes, checksum, width, height, duration_ms, created_at
        FROM saas.project_assets
        WHERE organization_id = ${input.organizationId} AND provider = ${input.provider}
          AND provider_asset_id = ${safeProviderAssetId}
      `;
      return rows[0] as Record<string, unknown> | undefined;
    });
    if (existing) return this.fromRow(existing);

    const maxBytes = input.maxBytes ?? (input.assetType === 'image'
      ? this.options.defaultMaxImageBytes ?? 30 * 1024 * 1024
      : this.options.defaultMaxVideoBytes ?? 250 * 1024 * 1024);
    const response = await fetch(source, { redirect: 'error', signal: AbortSignal.timeout(45_000) });
    if (!response.ok) throw new Error(`asset provider returned HTTP ${response.status}`);
    const responseMimeType = (response.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase();
    const mimeType = !responseMimeType || responseMimeType === 'application/octet-stream'
      ? (input.mimeType ?? responseMimeType)
      : responseMimeType;
    const allowedMime = input.assetType === 'image'
      ? /^image\/(png|jpeg|webp|avif)$/.test(mimeType)
      : /^video\/(mp4|webm|quicktime)$/.test(mimeType);
    if (!allowedMime) throw new Error(`unsupported generated asset content type: ${mimeType || 'missing'}`);
    const advertisedLength = Number(response.headers.get('content-length') ?? 0);
    if (advertisedLength > maxBytes) throw new Error('generated asset exceeds the configured size limit');
    if (!response.body) throw new Error('asset provider returned an empty response body');

    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      total += part.value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new Error('generated asset exceeds the configured size limit');
      }
      chunks.push(part.value);
    }
    if (total === 0) throw new Error('asset provider returned an empty asset');
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    const checksum = createHash('sha256').update(bytes).digest('hex');

    await this.storage.put(storageKey, bytes, { contentType: mimeType });
    try {
      const result = await this.db.tx({ organizationId: input.organizationId }, async (q) => {
        const inserted = await q`
          INSERT INTO saas.project_assets
            (organization_id, project_id, asset_id, asset_type, provider, provider_asset_id,
             source_url, storage_key, mime_type, size_bytes, checksum, width, height, duration_ms, created_by)
          VALUES
            (${input.organizationId}, ${input.projectId}, ${assetId}, ${input.assetType}, ${input.provider},
             ${safeProviderAssetId}, ${source.origin + source.pathname}, ${storageKey}, ${mimeType}, ${bytes.byteLength},
             ${checksum}, ${input.width ?? null}, ${input.height ?? null}, ${input.durationMs ?? null}, ${input.createdBy})
          ON CONFLICT (organization_id, provider, provider_asset_id) DO NOTHING
          RETURNING organization_id, project_id, asset_id, asset_type, provider, provider_asset_id,
                    storage_key, mime_type, size_bytes, checksum, width, height, duration_ms, created_at
        `;
        if (inserted[0]) return { record: this.fromRow(inserted[0] as Record<string, unknown>), inserted: true };
        const raced = await q`
          SELECT organization_id, project_id, asset_id, asset_type, provider, provider_asset_id,
                 storage_key, mime_type, size_bytes, checksum, width, height, duration_ms, created_at
          FROM saas.project_assets
          WHERE organization_id = ${input.organizationId} AND provider = ${input.provider}
            AND provider_asset_id = ${input.providerAssetId}
        `;
        if (!raced[0]) throw new Error('asset catalog insert conflicted but the existing asset could not be loaded');
        return { record: this.fromRow(raced[0] as Record<string, unknown>), inserted: false };
      });
      if (!result.inserted) await this.storage.delete(storageKey).catch(() => false);
      return result.record;
    } catch (error) {
      await this.storage.delete(storageKey).catch(() => false);
      throw error;
    }
  }

  async list(organizationId: string, projectId: string): Promise<ProjectAssetRecord[]> {
    return this.db.tx({ organizationId }, async (q) => {
      const rows = await q`
        SELECT organization_id, project_id, asset_id, asset_type, provider, provider_asset_id,
               storage_key, mime_type, size_bytes, checksum, width, height, duration_ms, created_at
        FROM saas.project_assets
        WHERE organization_id = ${organizationId} AND project_id = ${projectId}
        ORDER BY created_at DESC
      `;
      return rows.map((row) => this.fromRow(row as Record<string, unknown>));
    });
  }

  private fromRow(row: Record<string, unknown>): ProjectAssetRecord {
    return {
      organizationId: String(row.organization_id),
      projectId: String(row.project_id),
      assetId: String(row.asset_id),
      assetType: row.asset_type as 'image' | 'video',
      provider: String(row.provider),
      providerAssetId: String(row.provider_asset_id),
      storageKey: String(row.storage_key),
      mimeType: String(row.mime_type),
      sizeBytes: Number(row.size_bytes),
      checksum: String(row.checksum),
      ...(row.width == null ? {} : { width: Number(row.width) }),
      ...(row.height == null ? {} : { height: Number(row.height) }),
      ...(row.duration_ms == null ? {} : { durationMs: Number(row.duration_ms) }),
      createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : new Date(String(row.created_at)).toISOString(),
    };
  }
}
