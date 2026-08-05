import type { MediaItem } from '@cineflow/shared';
import type { AudioSearchProvider } from '@cineflow/providers';
import { fallbackSearch } from '../fallback.js';
import type { Tool, ToolContext } from '../types.js';

export interface SearchSoundEffectsInput {
  query: string;
  limit?: number;
  durationMaxMs?: number;
}

/**
 * SearchSoundEffects: SFX across sfx-capable providers.
 * Fallback chain: pixabay, zapsplat.
 */
export class SearchSoundEffectsTool implements Tool<SearchSoundEffectsInput, MediaItem[]> {
  readonly id = 'search-sound-effects' as const;
  readonly description = 'search sound effects across providers';

  async execute(input: SearchSoundEffectsInput, context: ToolContext): Promise<MediaItem[]> {
    const providers = context.providers.byCapability('sfx') as unknown as (AudioSearchProvider & { id: string })[];
    if (providers.length === 0) {
      throw new Error('no sfx providers registered');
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
          kind: 'sfx',
          limit: input.limit ?? 10,
          durationMaxMs: input.durationMaxMs,
        }),
    );
  }
}
