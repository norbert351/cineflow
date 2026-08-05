import type { Cache } from '@cineflow/cache';
import type { MediaItem, ProviderId } from '@cineflow/shared';
import type { StorageDriver } from '@cineflow/storage';
import { StreamingSha256 } from './hash.js';

export interface DownloadResult {
  key: string;
  hash: string;
  bytes: number;
  mimeType?: string;
  /** True when an identical asset was already in storage. */
  deduplicated: boolean;
}

export interface DownloadOptions {
  /** Storage key prefix, e.g. `productions/<id>/assets`. */
  keyPrefix?: string;
  mimeType?: string;
  /** Skip the duplicate check and always store. */
  force?: boolean;
}

export interface HttpGet {
  (url: string, init?: RequestInit): Promise<Response>;
}

/**
 * Download manager. Fetches an asset, hashes it while streaming, persists it
 * to storage, and dedupes by content hash. The media cache records
 * hash-to-key mappings so identical assets across providers cost one fetch.
 */
export class DownloadManager {
  constructor(
    private readonly storage: StorageDriver,
    private readonly cache: Cache,
    private readonly fetchImpl: HttpGet = (url, init) => fetch(url, init),
  ) {}

  async download(item: Pick<MediaItem, 'url' | 'downloadUrl' | 'provider' | 'providerItemId' | 'kind'>, options: DownloadOptions = {}): Promise<DownloadResult> {
    const sourceUrl = item.downloadUrl ?? item.url;
    const response = await this.fetchImpl(sourceUrl, { redirect: 'follow' });
    if (!response.ok) {
      throw new Error(`download failed ${response.status} for ${sourceUrl}`);
    }
    if (response.body === null) {
      throw new Error(`download returned no body for ${sourceUrl}`);
    }

    const hasher = new StreamingSha256();
    const chunks: Uint8Array[] = [];
    const reader = response.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      hasher.update(value);
      chunks.push(value);
    }
    const hash = hasher.digest();

    const cachedKey = await this.cache.get<string>(`hash:${hash}`);
    if (cachedKey && !options.force) {
      return {
        key: cachedKey,
        hash,
        bytes: chunks.reduce((sum, chunk) => sum + chunk.length, 0),
        mimeType: options.mimeType ?? response.headers.get('content-type') ?? undefined,
        deduplicated: true,
      };
    }

    const key = `${options.keyPrefix ?? 'assets'}/${item.provider}/${item.providerItemId}-${hash.slice(0, 12)}`;
    const body = concat(chunks);
    await this.storage.put(key, body, { contentType: options.mimeType ?? response.headers.get('content-type') ?? undefined });
    await this.cache.set(`hash:${hash}`, key, 30 * 24 * 60 * 60 * 1000);

    return {
      key,
      hash,
      bytes: body.length,
      mimeType: options.mimeType ?? response.headers.get('content-type') ?? undefined,
      deduplicated: false,
    };
  }
}

export function concat(chunks: Uint8Array[]): Uint8Array {
  const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const result = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.length;
  }
  return result;
}

export type { ProviderId };
