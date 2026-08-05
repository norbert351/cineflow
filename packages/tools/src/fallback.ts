import type { MediaItem } from '@cineflow/shared';

/**
 * Multi-provider fallback engine. Tools call this instead of implementing
 * their own fallback logic. The pattern from the Phase 3 spec:
 * try providers in order, stop when enough results, merge, dedupe, rank.
 */

export interface FallbackConfig<P extends { id: string }> {
  /** Try providers in this order until enough results are collected. */
  providers: readonly P[];
  /** Minimum results to stop early. */
  enough?: number;
  /** Hard cap on results returned. */
  limit?: number;
}

export type SearchFn<P extends { id: string }> = (provider: P) => Promise<MediaItem[]>;

/**
 * Query providers in order, collecting until `enough` results exist, then
 * merge, dedupe by providerItemId, and rank by score.
 */
export async function fallbackSearch<P extends { id: string }>(config: FallbackConfig<P>, search: SearchFn<P>): Promise<MediaItem[]> {
  const { enough = 5, limit = 20 } = config;
  const collected: MediaItem[] = [];
  const failures: string[] = [];

  for (const provider of config.providers) {
    if (collected.length >= enough) break;
    try {
      const items = await search(provider);
      collected.push(...items);
    } catch (error) {
      failures.push(`${provider.id}: ${(error as Error).message}`);
    }
  }

  if (collected.length === 0 && failures.length > 0) {
    throw new Error(`all providers failed: ${failures.join('; ')}`);
  }

  return rankMedia(dedupeMedia(collected)).slice(0, limit);
}

/** Remove duplicates by provider+providerItemId and by download URL. */
export function dedupeMedia(items: MediaItem[]): MediaItem[] {
  const seen = new Set<string>();
  const result: MediaItem[] = [];
  for (const item of items) {
    const identity = `${item.provider}:${item.providerItemId}`;
    const urlKey = item.downloadUrl ?? item.url;
    if (seen.has(identity) || seen.has(`url:${urlKey}`)) continue;
    seen.add(identity);
    seen.add(`url:${urlKey}`);
    result.push(item);
  }
  return result;
}

/** Sort by score descending, stable within equal scores. */
export function rankMedia(items: MediaItem[]): MediaItem[] {
  return [...items].sort((a, b) => b.score - a.score);
}
