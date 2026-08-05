import type { MediaItem } from '@cineflow/shared';
import { ProviderBase } from '../base.js';
import { failureFromHttpStatus } from '../errors.js';
import type { AudioSearchProvider, AudioSearchRequest } from '../families.js';
import type { ProviderOptions } from '../types.js';

export interface PixabayMusicConfig {
  apiKey: string;
}

interface PixabayAudioFile {
  url?: string;
  duration?: number;
  width?: number;
  height?: number;
}

interface PixabayMusicHit {
  id: number;
  tags?: string;
  user?: string;
  audio?: PixabayAudioFile;
  duration?: number;
  views?: number;
  downloads?: number;
  likes?: number;
}

interface PixabayMusicResponse {
  hits?: PixabayMusicHit[];
}

/**
 * Pixabay music provider: royalty-free music tracks normalized to MediaItem.
 * Music only; the request kind is accepted but the query always targets the
 * music category, so results come back as kind 'music'.
 */
export class PixabayMusicProvider extends ProviderBase implements AudioSearchProvider {
  readonly id = 'pixabay-music' as const;
  readonly capabilities = ['music'] as const;

  private readonly apiKey: string;

  constructor(config: PixabayMusicConfig, options: ProviderOptions = {}) {
    super(options);
    this.apiKey = config.apiKey;
  }

  async search(request: AudioSearchRequest): Promise<MediaItem[]> {
    return this.run(async (signal) => {
      const params = new URLSearchParams({
        key: this.apiKey,
        q: request.query,
        per_page: String(request.limit ?? 20),
        category: 'music',
      });
      const response = await this.fetchImpl(`https://pixabay.com/api/?${params}`, { signal });
      const text = await response.text();
      if (!response.ok) {
        throw failureFromHttpStatus(this.id, response.status, text);
      }
      const body = JSON.parse(text) as PixabayMusicResponse;
      return (body.hits ?? [])
        .filter(
          (hit) =>
            request.durationMaxMs === undefined || (hit.duration ?? 0) * 1000 <= request.durationMaxMs,
        )
        .map((hit) => normalizeHit(hit));
    });
  }
}

function normalizeHit(hit: PixabayMusicHit): MediaItem {
  const audioUrl = hit.audio?.url ?? `https://cdn.pixabay.com/audio/${hit.id}.mp3`;
  const views = Math.max(1, hit.views ?? 0);
  return {
    provider: 'pixabay-music',
    providerItemId: String(hit.id),
    kind: 'music',
    url: audioUrl,
    downloadUrl: audioUrl,
    durationMs: (hit.duration ?? 0) * 1000,
    license: 'free',
    author: hit.user,
    tags: (hit.tags ?? '').split(', ').filter(Boolean),
    score: Math.min(10, 5 + Math.log10(views) * 0.7),
  };
}
