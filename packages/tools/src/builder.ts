import type { Cache } from '@cineflow/cache';
import type { MediaProbe } from '@cineflow/media';
import type { StorageDriver } from '@cineflow/storage';
import { ToolRegistry } from './registry.js';
import { CompressVideoTool } from './tools/compress-video.js';
import { DownloadAssetTool } from './tools/download-asset.js';
import { ExtractMetadataTool } from './tools/extract-metadata.js';
import { GenerateImageTool } from './tools/generate-image.js';
import { GenerateThumbnailTool } from './tools/generate-thumbnail.js';
import { GenerateVoiceTool } from './tools/generate-voice.js';
import { RankAssetsTool } from './tools/rank-assets.js';
import { RenderTimelineTool } from './tools/render-timeline.js';
import { SearchImagesTool } from './tools/search-images.js';
import { SearchMusicTool } from './tools/search-music.js';
import { SearchSoundEffectsTool } from './tools/search-sound-effects.js';
import { SearchStockVideoTool } from './tools/search-stock-video.js';
import { SearchWebTool } from './tools/search-web.js';
import { ScrapeWebTool } from './tools/scrape-web.js';
import { UploadAssetTool } from './tools/upload-asset.js';

export interface ToolDependencies {
  storage: StorageDriver;
  cache: Cache;
  probe: MediaProbe;
  /** Resolve a storage key to a local path for probing. */
  resolveLocalPath: (key: string) => string;
  ffmpegBinary?: string;
}

/** Build the full tool registry in one call. */
export function buildToolRegistry(deps: ToolDependencies): ToolRegistry {
  const registry = new ToolRegistry();
  registry.register(new SearchStockVideoTool());
  registry.register(new SearchImagesTool());
  registry.register(new SearchMusicTool());
  registry.register(new SearchSoundEffectsTool());
  registry.register(new SearchWebTool());
  registry.register(new ScrapeWebTool());
  registry.register(new GenerateVoiceTool());
  registry.register(new GenerateImageTool());
  registry.register(new GenerateThumbnailTool());
  registry.register(new DownloadAssetTool(deps.storage, deps.cache));
  registry.register(new UploadAssetTool(deps.storage));
  registry.register(new RankAssetsTool());
  registry.register(new ExtractMetadataTool(deps.probe, deps.resolveLocalPath));
  registry.register(new RenderTimelineTool());
  registry.register(new CompressVideoTool(deps.ffmpegBinary));
  return registry;
}
