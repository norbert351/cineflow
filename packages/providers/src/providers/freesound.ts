import type { MediaItem } from '@cineflow/shared';
import { ProviderBase } from '../base.js';
import { failureFromHttpStatus } from '../errors.js';
import type { AudioSearchProvider, AudioSearchRequest } from '../families.js';
import type { ProviderOptions } from '../types.js';

export interface FreesoundConfig {
  apiKey: string;
}

interface FreesoundPreview {
  'preview-hq-mp3'?: string;
  'preview-lq-mp3'?: string;
  'preview-hq-ogg'?: string;
  'preview-lq-ogg'?: string;
}

interface FreesoundHit {
  id: number;
  name?: string;
  tags?: string[];
  username?: string;
  license?: string;
  duration?: number;
  url?: string;
  previews?: FreesoundPreview;
  score?: number;
}

interface FreesoundSearchResponse {
  results?: FreesoundHit[];
}

/**
 * Freesound search adapter. CINEFLOW only accepts CC0 sounds from this
 * provider. The API key is server-side and never returned to agents or clients.
 *
 * Freesound's free API terms are non-commercial. Factory registration is
 * gated by an explicit non-commercial-use setting or confirmation of a
 * separate commercial API agreement.
 */
export class FreesoundProvider extends ProviderBase implements AudioSearchProvider {
  readonly id = 'freesound' as const;
  readonly capabilities = ['sfx'] as const;

  private readonly apiKey: string;

  constructor(config: FreesoundConfig, options: ProviderOptions = {}) {
    super({ maxRps: 2, ...options });
    this.apiKey = config.apiKey;
  }


  /** Download a CC0 preview after re-checking its licence against the API. */
  async downloadCc0Preview(soundId: string): Promise<{ bytes: Uint8Array; contentType: string; durationMs: number; sourceUrl: string; author?: string }> {
    if (!/^\\d+$/.test(soundId)) throw new Error('soundId must be a numeric Freesound ID');
    return this.run(async (signal) => {
      const detailsResponse = await this.fetchImpl(`https://freesound.org/apiv2/sounds/${soundId}/?fields=id,name,username,license,duration,url,previews`, {
        headers: { authorization: `Token ${this.apiKey}` }, signal,
      });
      const detailsText = await detailsResponse.text();
      if (!detailsResponse.ok) throw failureFromHttpStatus(this.id, detailsResponse.status, detailsText);
      const details = JSON.parse(detailsText) as FreesoundHit;
      if (details.license !== 'Creative Commons 0') throw new Error('Only Creative Commons 0 sound effects can be imported');
      const preview = details.previews?.['preview-hq-mp3'] ?? details.previews?.['preview-lq-mp3'];
      if (!preview) throw new Error('Freesound sound does not provide an MP3 preview');
      const previewUrl = new URL(preview);
      if (previewUrl.protocol !== 'https:' || !(previewUrl.hostname === 'freesound.org' || previewUrl.hostname.endsWith('.freesound.org'))) {
        throw new Error('Freesound returned an untrusted preview URL');
      }
      const audioResponse = await this.fetchImpl(previewUrl, { signal });
      if (!audioResponse.ok) throw failureFromHttpStatus(this.id, audioResponse.status, await audioResponse.text());
      const contentType = (audioResponse.headers.get('content-type') ?? '').split(';')[0]?.trim().toLowerCase() ?? '';
      if (!['audio/mpeg', 'audio/mp3', 'application/octet-stream'].includes(contentType)) {
        throw new Error(`Freesound preview has unsupported content type: ${contentType || 'unknown'}`);
      }
      const declaredSize = Number(audioResponse.headers.get('content-length') ?? 0);
      if (declaredSize > 25 * 1024 * 1024) throw new Error('Freesound preview exceeds the 25 MB import limit');
      const bytes = new Uint8Array(await audioResponse.arrayBuffer());
      if (bytes.byteLength === 0 || bytes.byteLength > 25 * 1024 * 1024) throw new Error('Freesound preview is empty or exceeds the 25 MB import limit');
      return {
        bytes, contentType: 'audio/mpeg', durationMs: Math.round((details.duration ?? 0) * 1000),
        sourceUrl: `https://freesound.org/s/${soundId}/`, author: details.username,
      };
    });
  }

  async search(request: AudioSearchRequest): Promise<MediaItem[]> {
    if (request.kind !== 'sfx') return [];

    return this.run(async (signal) => {
      const limit = Math.max(1, Math.min(150, Math.floor(request.limit ?? 20)));
      const params = new URLSearchParams({
        query: request.query,
        filter: 'license:"Creative Commons 0"',
        fields: 'id,name,tags,username,license,duration,url,previews,score',
        page_size: String(limit),
      });
      const response = await this.fetchImpl(
        `https://freesound.org/apiv2/search/?${params.toString()}`,
        {
          headers: { authorization: `Token ${this.apiKey}` },
          signal,
        },
      );
      const text = await response.text();
      if (!response.ok) throw failureFromHttpStatus(this.id, response.status, text);

      const body = JSON.parse(text) as FreesoundSearchResponse;
      return (body.results ?? [])
        .filter((hit) => hit.license === 'Creative Commons 0')
        .filter((hit) => request.durationMaxMs === undefined || (hit.duration ?? 0) * 1000 <= request.durationMaxMs)
        .map(normalizeFreesoundHit)
        .filter((item): item is MediaItem => item !== undefined);
    });
  }
}

function normalizeFreesoundHit(hit: FreesoundHit): MediaItem | undefined {
  const preview = hit.previews?.['preview-hq-mp3'] ?? hit.previews?.['preview-lq-mp3'];
  if (!preview || !Number.isFinite(hit.id)) return undefined;

  return {
    provider: 'freesound',
    providerItemId: String(hit.id),
    kind: 'sfx',
    url: preview,
    downloadUrl: preview,
    license: 'free',
    licenseName: 'Creative Commons 0',
    licenseUrl: 'https://creativecommons.org/publicdomain/zero/1.0/',
    attributionRequired: false,
    sourceUrl: hit.url ?? `https://freesound.org/s/${hit.id}/`,
    author: hit.username,
    durationMs: hit.duration === undefined ? undefined : Math.round(hit.duration * 1000),
    tags: hit.tags ?? [],
    score: Math.max(0, Math.min(10, hit.score ?? 7)),
  };
}
