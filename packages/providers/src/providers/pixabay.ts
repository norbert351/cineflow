import type { MediaItem } from '@cineflow/shared';
import { ProviderBase } from '../base.js';
import { failureFromHttpStatus } from '../errors.js';
import type { MediaSearchRequest, StockMediaProvider } from '../families.js';
import type { ProviderOptions } from '../types.js';

export interface PixabayConfig {
  apiKey: string;
}

interface PixabayHit {
  id: number;
  tags?: string;
  user?: string;
  views?: number;
  downloads?: number;
  imageWidth?: number;
  imageHeight?: number;
  largeImageURL?: string;
  webformatURL?: string;
  videos?: { large?: { url?: string; width?: number; height?: number }; medium?: { url?: string } };
  duration?: number;
}

/**
 * Pixabay stock provider: videos and images via the pixabay API.
 * Thin wrapper; fallback and ranking live in the tool layer.
 */
export class PixabayProvider extends ProviderBase implements StockMediaProvider {
  readonly id = 'pixabay' as const;
  readonly capabilities = ['stock-video', 'stock-image'] as const;

  private readonly apiKey: string;

  constructor(config: PixabayConfig, options: ProviderOptions = {}) {
    super(options);
    this.apiKey = config.apiKey;
  }

  async search(request: MediaSearchRequest): Promise<MediaItem[]> {
    return this.run(async (signal) => {
      // Pixabay rejects per_page below 3 with HTTP 400; clamp so small
      // limits from the research layer never fail the request
      const perPage = Math.max(3, request.limit ?? 15);
      const params = new URLSearchParams({
        key: this.apiKey,
        q: request.query,
        per_page: String(perPage),
        ...(request.kind === 'video' ? { video_type: 'film' } : {}),
      });
      const response = await this.fetchImpl(`https://pixabay.com/api/?${params}`, { signal });
      const text = await response.text();
      if (!response.ok) {
        throw failureFromHttpStatus(this.id, response.status, text);
      }
      const body = JSON.parse(text) as { hits?: PixabayHit[] };
      return (body.hits ?? []).map((hit) => normalizePixabay(hit, request.kind));
    });
  }
}

export function normalizePixabay(hit: PixabayHit, kind: 'video' | 'image'): MediaItem {
  const tags = (hit.tags ?? '').split(', ').filter(Boolean);
  const score = Math.min(10, Math.round((5 + Math.log10(Math.max(1, hit.views ?? 1)) * 0.7) * 10) / 10);
  if (kind === 'video') {
    const video = hit.videos?.large;
    return {
      provider: 'pixabay',
      providerItemId: String(hit.id),
      kind: 'video',
      url: video?.url ?? hit.videos?.medium?.url ?? `https://pixabay.com/videos/${hit.id}/`,
      downloadUrl: video?.url ?? hit.videos?.medium?.url,
      license: 'free',
      author: hit.user,
      width: video?.width ?? hit.imageWidth,
      height: video?.height ?? hit.imageHeight,
      durationMs: hit.duration !== undefined ? hit.duration * 1000 : undefined,
      tags,
      score,
    };
  }
  return {
    provider: 'pixabay',
    providerItemId: String(hit.id),
    kind: 'image',
    url: hit.largeImageURL ?? hit.webformatURL ?? `https://pixabay.com/photos/${hit.id}/`,
    downloadUrl: hit.largeImageURL ?? hit.webformatURL,
    license: 'free',
    author: hit.user,
    width: hit.imageWidth,
    height: hit.imageHeight,
    tags,
    score,
  };
}
