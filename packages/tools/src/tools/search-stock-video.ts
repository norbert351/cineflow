import type { MediaItem } from '@cineflow/shared';
import type { StockMediaProvider } from '@cineflow/providers';
import { fallbackSearch } from '../fallback.js';
import type { Tool, ToolContext } from '../types.js';

export interface SearchStockVideoInput {
  query: string;
  limit?: number;
  orientation?: 'landscape' | 'portrait' | 'square';
  minWidth?: number;
}

/**
 * SearchStockVideo: stock footage across every video-capable provider.
 * Fallback chain: pexels, pixabay. Agents never know which provider won.
 */
export class SearchStockVideoTool implements Tool<SearchStockVideoInput, MediaItem[]> {
  readonly id = 'search-stock-video' as const;
  readonly description = 'search stock video clips across providers';

  async execute(input: SearchStockVideoInput, context: ToolContext): Promise<MediaItem[]> {
    const providers = context.providers.byCapability('stock-video') as unknown as (StockMediaProvider & { id: string })[];
    if (providers.length === 0) {
      throw new Error('no stock video providers registered');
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
          kind: 'video',
          limit: input.limit ?? 15,
          orientation: input.orientation,
          minWidth: input.minWidth,
        }),
    );
  }
}
