import type { Cache } from '@cineflow/cache';
import type { MediaItem } from '@cineflow/shared';
import type { StorageDriver } from '@cineflow/storage';
import type { DownloadResult, HttpGet } from '@cineflow/media';
import type { Tool, ToolContext } from '../types.js';

export interface DownloadAssetInput {
  item: MediaItem;
  keyPrefix?: string;
  force?: boolean;
}

export interface DownloadAssetOutput {
  key: string;
  hash: string;
  bytes: number;
  deduplicated: boolean;
}

/**
 * DownloadAsset: fetch a provider item into platform storage. Uses the media
 * download manager: hash while streaming, dedupe by content hash, cache the
 * mapping. Agents never fetch remote assets themselves.
 */
export class DownloadAssetTool implements Tool<DownloadAssetInput, DownloadAssetOutput> {
  readonly id = 'download-asset' as const;
  readonly description = 'download a media item into platform storage';

  constructor(
    private readonly storage: StorageDriver,
    private readonly cache: Cache,
    private readonly fetchImpl?: HttpGet,
  ) {}

  async execute(input: DownloadAssetInput, _context: ToolContext): Promise<DownloadAssetOutput> {
    const { DownloadManager } = await import('@cineflow/media');
    const manager = new DownloadManager(this.storage, this.cache, this.fetchImpl);
    const result: DownloadResult = await manager.download(input.item, {
      keyPrefix: input.keyPrefix,
      force: input.force,
    });
    return {
      key: result.key,
      hash: result.hash,
      bytes: result.bytes,
      deduplicated: result.deduplicated,
    };
  }
}
