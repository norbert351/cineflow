/**
 * Cache abstraction. The platform caches at seven layers: provider responses,
 * media blobs, thumbnails, research output, LLM calls, voice, and rendering
 * results. Every layer shares one store interface so backends (memory, redis,
 * future) are interchangeable.
 */

export interface CacheStats {
  hits: number;
  misses: number;
  sets: number;
  evictions: number;
}

export interface CacheStore {
  get<T>(key: string): Promise<T | undefined>;
  set<T>(key: string, value: T, ttlMs?: number): Promise<void>;
  delete(key: string): Promise<boolean>;
  has(key: string): Promise<boolean>;
  clear(): Promise<void>;
  stats(): CacheStats;
}

/** Canonical cache namespaces. Keys are scoped per namespace. */
export const CACHE_NAMESPACES = [
  'provider',
  'media',
  'thumbnail',
  'research',
  'llm',
  'voice',
  'rendering',
] as const;

export type CacheNamespace = (typeof CACHE_NAMESPACES)[number];

export function cacheKey(namespace: CacheNamespace, key: string): string {
  return `${namespace}:${key}`;
}
