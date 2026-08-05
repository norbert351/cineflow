import type { MediaItem } from '@cineflow/shared';
import { ProviderBase } from '../base.js';
import { failureFromHttpStatus } from '../errors.js';
import type { AudioSearchProvider, AudioSearchRequest } from '../families.js';
import type { ProviderOptions } from '../types.js';

export interface ZapSplatConfig {
  apiKey: string;
}

interface ZapSplatResult {
  id?: number | string;
  title?: string;
  url?: string;
  download_url?: string;
  duration?: number;
  license?: string;
  tags?: string[] | string;
  preview?: string;
}

type ZapSplatResponse = ZapSplatResult[] | { results?: ZapSplatResult[] };

/**
 * ZapSplat sound effects provider. Endpoint shape unverified, adjust when
 * integrating: the search response is normalized defensively so both a
 * { results: [...] } envelope and a bare array are accepted.
 */
export class ZapSplatProvider extends ProviderBase implements AudioSearchProvider {
  readonly id = 'zapsplat' as const;
  readonly capabilities = ['sfx'] as const;

  private readonly apiKey: string;

  constructor(config: ZapSplatConfig, options: ProviderOptions = {}) {
    super(options);
    this.apiKey = config.apiKey;
  }

  async search(request: AudioSearchRequest): Promise<MediaItem[]> {
    return this.run(async (signal) => {
      const params = new URLSearchParams({
        search: request.query,
        count: String(request.limit ?? 20),
      });
      const response = await this.fetchImpl(
        `https://www.zapsplat.com/wp-json/zapsplat/v1/search?${params}`,
        {
          headers: { authorization: `Bearer ${this.apiKey}` },
          signal,
        },
      );
      const text = await response.text();
      if (!response.ok) {
        throw failureFromHttpStatus(this.id, response.status, text);
      }
      const body = JSON.parse(text) as ZapSplatResponse;
      const results = Array.isArray(body) ? body : (body.results ?? []);
      return results
        .filter(
          (result) =>
            request.durationMaxMs === undefined ||
            (result.duration ?? 0) * 1000 <= request.durationMaxMs,
        )
        .map((result, index) => normalizeResult(result, index));
    });
  }
}

function normalizeResult(result: ZapSplatResult, index: number): MediaItem {
  const downloadUrl = result.download_url ?? result.preview ?? result.url ?? '';
  const tags = Array.isArray(result.tags)
    ? result.tags
    : typeof result.tags === 'string'
      ? result.tags
          .split(',')
          .map((tag) => tag.trim())
          .filter(Boolean)
      : [];
  return {
    provider: 'zapsplat',
    providerItemId: String(result.id ?? `zapsplat-${index}`),
    kind: 'sfx',
    url: downloadUrl,
    downloadUrl,
    durationMs: (result.duration ?? 0) * 1000,
    license: 'free',
    author: result.title,
    tags,
    score: 6,
  };
}
