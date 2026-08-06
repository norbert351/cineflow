import type { Cache } from '@cineflow/cache';
import type { MediaItem } from '@cineflow/shared';

/**
 * Cache-first media search. The asset selector always searches the cache
 * before touching a stock provider. Keys are normalized query, kind, and
 * orientation so the same search hits across scenes and productions.
 * The cache stores normalized MediaItems only, never provider-specific
 * response objects.
 */

export type MediaSearchKind = 'video' | 'image';

export interface MediaSearchKey {
  query: string;
  kind: MediaSearchKind;
  orientation?: 'landscape' | 'portrait' | 'square';
}

export interface MediaSearchResult {
  items: MediaItem[];
  fromCache: boolean;
}

export interface MediaSearchCacheStats {
  hits: number;
  misses: number;
  stores: number;
}

export const MEDIA_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

function normalizeQuery(query: string): string {
  return query.trim().toLowerCase().replace(/\s+/g, ' ');
}

/** Stable cache key. The media namespace already prefixes the store key. */
export function mediaCacheKey(key: MediaSearchKey): string {
  return `stock:${key.kind}:${key.orientation ?? 'any'}:${normalizeQuery(key.query)}`;
}

export class MediaSearchCache {
  private hits = 0;
  private misses = 0;
  private stores = 0;

  constructor(
    private readonly cache: Cache,
    private readonly ttlMs: number = MEDIA_CACHE_TTL_MS,
  ) {}

  keyFor(key: MediaSearchKey): string {
    return mediaCacheKey(key);
  }

  /** Cache-only lookup. Returns undefined on a miss. */
  async get(key: MediaSearchKey): Promise<MediaItem[] | undefined> {
    const items = await this.cache.get<MediaItem[]>(this.keyFor(key));
    if (items) {
      this.hits += 1;
    } else {
      this.misses += 1;
    }
    return items;
  }

  async set(key: MediaSearchKey, items: MediaItem[]): Promise<void> {
    this.stores += 1;
    await this.cache.set(this.keyFor(key), items, this.ttlMs);
  }

  /**
   * Cache-first search: return the cached result when present, otherwise
   * run the producer, store the result, and return it. Producer failures
   * propagate and are never cached.
   */
  async search(key: MediaSearchKey, producer: () => Promise<MediaItem[]>): Promise<MediaSearchResult> {
    const cached = await this.get(key);
    if (cached) return { items: cached, fromCache: true };
    const items = await producer();
    await this.set(key, items);
    return { items, fromCache: false };
  }

  stats(): MediaSearchCacheStats {
    return { hits: this.hits, misses: this.misses, stores: this.stores };
  }
}
