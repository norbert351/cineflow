import type { MediaItem } from '@cineflow/shared';
import type { StockMediaProvider } from '@cineflow/providers';
import { fallbackSearch } from '../fallback.js';
import type { Tool, ToolContext } from '../types.js';

export interface SearchImagesInput {
  query: string;
  limit?: number;
  orientation?: 'landscape' | 'portrait' | 'square';
  minWidth?: number;
  minHeight?: number;
}

/**
 * SearchImages: stock photos across every image-capable provider.
 * Fallback chain: pexels, pixabay, unsplash.
 */
export class SearchImagesTool implements Tool<SearchImagesInput, MediaItem[]> {
  readonly id = 'search-images' as const;
  readonly description = 'search stock images across providers';

  async execute(input: SearchImagesInput, context: ToolContext): Promise<MediaItem[]> {
    const providers = context.providers.byCapability('stock-image') as unknown as (StockMediaProvider & { id: string })[];
    if (providers.length === 0) {
      throw new Error('no stock image providers registered');
    }
    return fallbackSearch(
      {
        providers,
        enough: input.limit ?? 5,
        limit: input.limit ?? 20,
      },
      (provider) =>
        provider.search({
          query: input.query,
          kind: 'image',
          limit: input.limit ?? 15,
          orientation: input.orientation,
          minWidth: input.minWidth,
          minHeight: input.minHeight,
        }),
    );
  }
}
