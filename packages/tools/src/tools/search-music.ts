import type { MediaItem } from '@cineflow/shared';
import type { AudioSearchProvider } from '@cineflow/providers';
import { fallbackSearch } from '../fallback.js';
import type { Tool, ToolContext } from '../types.js';

export interface SearchMusicInput {
  query: string;
  limit?: number;
  durationMaxMs?: number;
  mood?: string;
}

/**
 * SearchMusic: music tracks across music-capable providers.
 * Fallback chain: pixabay-music, zapsplat.
 */
export class SearchMusicTool implements Tool<SearchMusicInput, MediaItem[]> {
  readonly id = 'search-music' as const;
  readonly description = 'search music tracks across providers';

  async execute(input: SearchMusicInput, context: ToolContext): Promise<MediaItem[]> {
    const providers = context.providers.byCapability('music') as unknown as (AudioSearchProvider & { id: string })[];
    if (providers.length === 0) {
      throw new Error('no music providers registered');
    }
    return fallbackSearch(
      {
        providers,
        enough: input.limit ?? 3,
        limit: input.limit ?? 10,
      },
      (provider) =>
        provider.search({
          query: input.query,
          kind: 'music',
          limit: input.limit ?? 10,
          durationMaxMs: input.durationMaxMs,
          mood: input.mood,
        }),
    );
  }
}
