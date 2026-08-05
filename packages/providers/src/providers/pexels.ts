import type { MediaItem } from '@cineflow/shared';
import { ProviderBase } from '../base.js';
import { failureFromHttpStatus } from '../errors.js';
import type { MediaSearchRequest, StockMediaProvider } from '../families.js';
import type { ProviderOptions } from '../types.js';

export interface PexelsConfig {
  apiKey: string;
}

interface PexelsVideo {
  id: number;
  url: string;
  width: number;
  height: number;
  duration: number;
  image: string;
  user?: { name?: string };
  video_files?: Array<{ link: string; quality: string; width?: number; height?: number }>;
}

interface PexelsPhoto {
  id: number;
  url: string;
  photographer?: string;
  width: number;
  height: number;
  alt?: string;
  src?: { original?: string; large2x?: string };
}

/**
 * Pexels stock provider: videos and photos, normalized to MediaItem.
 * Thin wrapper only; the tool layer owns fallback and ranking.
 */
export class PexelsProvider extends ProviderBase implements StockMediaProvider {
  readonly id = 'pexels' as const;
  readonly capabilities = ['stock-video', 'stock-image'] as const;

  private readonly apiKey: string;

  constructor(config: PexelsConfig, options: ProviderOptions = {}) {
    super(options);
    this.apiKey = config.apiKey;
  }

  async search(request: MediaSearchRequest): Promise<MediaItem[]> {
    return this.run(async (signal) => {
      const endpoint = request.kind === 'video' ? 'https://api.pexels.com/videos/search' : 'https://api.pexels.com/v1/search';
      const params = new URLSearchParams({
        query: request.query,
        per_page: String(request.limit ?? 15),
        ...(request.orientation ? { orientation: request.orientation } : {}),
      });
      const response = await this.fetchImpl(`${endpoint}?${params}`, {
        headers: { authorization: this.apiKey },
        signal,
      });
      const text = await response.text();
      if (!response.ok) {
        throw failureFromHttpStatus(this.id, response.status, text);
      }
      const body = JSON.parse(text) as { videos?: PexelsVideo[]; photos?: PexelsPhoto[] };
      if (request.kind === 'video') {
        return (body.videos ?? []).map(normalizeVideo);
      }
      return (body.photos ?? []).map((photo) => normalizePhoto(photo));
    });
  }
}

function normalizeVideo(video: PexelsVideo): MediaItem {
  const file = video.video_files?.find((f) => f.quality === 'hd') ?? video.video_files?.[0];
  const tags = [video.url.split('/').filter(Boolean).pop() ?? ''].filter(Boolean);
  return {
    provider: 'pexels',
    providerItemId: String(video.id),
    kind: 'video',
    url: video.url,
    downloadUrl: file?.link ?? video.url,
    thumbnailUrl: video.image,
    license: 'free',
    author: video.user?.name,
    width: file?.width ?? video.width,
    height: file?.height ?? video.height,
    durationMs: video.duration * 1000,
    tags,
    score: 6,
  };
}

function normalizePhoto(photo: PexelsPhoto): MediaItem {
  return {
    provider: 'pexels',
    providerItemId: String(photo.id),
    kind: 'image',
    url: photo.url,
    downloadUrl: photo.src?.large2x ?? photo.src?.original ?? photo.url,
    license: 'free',
    author: photo.photographer,
    width: photo.width,
    height: photo.height,
    tags: [photo.alt ?? ''].filter(Boolean),
    score: 6,
  };
}
