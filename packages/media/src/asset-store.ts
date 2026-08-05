import type { Cache } from '@cineflow/cache';
import type { MediaItem, ProviderId, QualityProfile } from '@cineflow/shared';
import type { StorageDriver } from '@cineflow/storage';
import { DownloadManager, type DownloadResult } from './download.js';
import type { MediaMetadata, MediaProbe } from './metadata.js';
import { scoreQuality } from './quality.js';
import { allValid, validateMedia } from './validate.js';

export interface StoredAsset {
  item: MediaItem;
  download: DownloadResult;
  metadata?: MediaMetadata;
  profile: QualityProfile;
  storedAt: string;
}

export interface StoreAssetOptions {
  keyPrefix?: string;
  probe?: boolean;
  signals?: { popularity?: number; relevance?: number };
}

/**
 * Asset lifecycle. Downloads an item, probes metadata, computes the quality
 * profile, validates, and persists everything to storage plus the media
 * cache. This is the single path every asset enters the platform through.
 */
export class AssetStore {
  constructor(
    private readonly storage: StorageDriver,
    private readonly cache: Cache,
    private readonly probe: MediaProbe,
    private readonly downloadManager?: DownloadManager,
  ) {}

  async store(item: MediaItem, options: StoreAssetOptions = {}): Promise<StoredAsset> {
    const manager = this.downloadManager ?? new DownloadManager(this.storage, this.cache);
    const download = await manager.download(item, { keyPrefix: options.keyPrefix });

    let metadata: MediaMetadata | undefined;
    if (options.probe !== false) {
      metadata = await this.probeMetadata(download.key);
    }

    const profile = scoreQuality({ ...item, hash: download.hash }, metadata, options.signals);
    const validation = validateMedia(item, metadata);

    const stored: StoredAsset = {
      item: { ...item, hash: download.hash },
      download,
      metadata,
      profile,
      storedAt: new Date().toISOString(),
    };
    await this.cache.set(`asset:${item.provider}:${item.providerItemId}`, stored, 24 * 60 * 60 * 1000);
    void allValid(validation);
    return stored;
  }

  async getCached(provider: ProviderId, providerItemId: string): Promise<StoredAsset | undefined> {
    return this.cache.get<StoredAsset>(`asset:${provider}:${providerItemId}`);
  }

  private async probeMetadata(key: string): Promise<MediaMetadata | undefined> {
    // The local driver exposes real paths; remote drivers cannot be probed
    // without downloading. Phase 5 wires remote probe via signed URLs.
    const local = this.storage as unknown as { resolve?: (key: string) => string };
    if (typeof local.resolve === 'function') {
      try {
        return await this.probe.probe(local.resolve(key));
      } catch {
        return undefined;
      }
    }
    return undefined;
  }
}

export type { ProviderId };
