import type { MediaItem } from '@cineflow/shared';
import { ProviderBase } from '../base.js';
import { failureFromHttpStatus } from '../errors.js';
import type { MediaSearchRequest, StockMediaProvider } from '../families.js';
import type { ProviderOptions } from '../types.js';

export interface UnsplashConfig {
  accessKey: string;
}

interface UnsplashResult {
  id: string;
  alt_description?: string | null;
  description?: string | null;
  width?: number;
  height?: number;
  urls?: { raw?: string; regular?: string };
  user?: { name?: string };
  links?: { html?: string };
}

/**
 * Unsplash stock provider: images only. Requires the demo-friendly
 * Client-ID auth header.
 */
export class UnsplashProvider extends ProviderBase implements StockMediaProvider {
  readonly id = 'unsplash' as const;
  readonly capabilities = ['stock-image'] as const;

  private readonly accessKey: string;

  constructor(config: UnsplashConfig, options: ProviderOptions = {}) {
    super(options);
    this.accessKey = config.accessKey;
  }

  async search(request: MediaSearchRequest): Promise<MediaItem[]> {
    return this.run(async (signal) => {
      const params = new URLSearchParams({
        query: request.query,
        per_page: String(request.limit ?? 15),
      });
      const response = await this.fetchImpl(`https://api.unsplash.com/search/photos?${params}`, {
        headers: { authorization: `Client-ID ${this.accessKey}` },
        signal,
      });
      const text = await response.text();
      if (!response.ok) {
        throw failureFromHttpStatus(this.id, response.status, text);
      }
      const body = JSON.parse(text) as { results?: UnsplashResult[] };
      return (body.results ?? []).map((photo) => normalizeUnsplash(photo));
    });
  }
}

export function normalizeUnsplash(photo: UnsplashResult): MediaItem {
  const description = photo.alt_description ?? photo.description ?? '';
  const tags = description.split(/\s+/).filter(Boolean).slice(0, 10);
  const rawUrl = photo.urls?.raw ?? photo.urls?.regular ?? '';
  const downloadUrl = rawUrl ? `${rawUrl}${rawUrl.includes('?') ? '&' : '?'}auto=format&fit=max&w=2400` : rawUrl;
  return {
    provider: 'unsplash',
    providerItemId: photo.id,
    kind: 'image',
    url: photo.links?.html ?? rawUrl,
    downloadUrl,
    license: 'standard',
    author: photo.user?.name,
    width: photo.width,
    height: photo.height,
    tags,
    score: 6.5,
  };
}
