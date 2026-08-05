import type { MediaItem, QualityProfile } from '@cineflow/shared';
import { rankMedia } from '../fallback.js';
import type { Tool, ToolContext } from '../types.js';

export interface RankAssetsInput {
  items: MediaItem[];
  /** Query the results are ranked for; boosts tag relevance. */
  query?: string;
}

export interface RankedAsset {
  item: MediaItem;
  profile: QualityProfile;
}

/**
 * RankAssets: order candidate assets by quality and query relevance.
 * Pure function over MediaItems; no provider calls. The top result is what
 * the asset selector presents to later stages.
 */
export class RankAssetsTool implements Tool<RankAssetsInput, RankedAsset[]> {
  readonly id = 'rank-assets' as const;
  readonly description = 'rank candidate assets by quality and relevance';

  async execute(input: RankAssetsInput, _context: ToolContext): Promise<RankedAsset[]> {
    const query = input.query?.toLowerCase() ?? '';
    const scored = input.items.map((item) => {
      let relevance = item.score / 10;
      if (query) {
        const haystack = [...item.tags, item.author ?? ''].join(' ').toLowerCase();
        const overlap = query.split(/\s+/).filter((term) => haystack.includes(term)).length;
        if (overlap > 0) relevance = Math.min(1, relevance + overlap * 0.15);
      }
      const profile: QualityProfile = {
        provider: item.provider,
        license: item.license,
        hash: item.hash ?? '',
        width: item.width,
        height: item.height,
        visualRelevance: relevance,
        overallScore: Math.round((item.score + relevance * 2) * 10) / 10,
      };
      return { item, profile };
    });
    return rankMedia(scored.map((s) => ({ ...s.item, score: s.profile.overallScore }))).map((ranked) => ({
      item: ranked,
      profile: scored.find((s) => s.item.providerItemId === ranked.providerItemId && s.item.provider === ranked.provider)?.profile ?? {
        provider: ranked.provider,
        license: ranked.license,
        hash: ranked.hash ?? '',
        overallScore: ranked.score,
      },
    }));
  }
}
