import { MemoryCacheStore } from './memory.js';
import { cacheKey, type CacheNamespace, type CacheStats, type CacheStore } from './types.js';

/**
 * Namespaced cache facade. Tools and services get a typed cache per domain
 * (provider, media, thumbnail, research, llm, voice, rendering) and never
 * construct keys by hand.
 */
export class Cache {
  constructor(
    private readonly namespace: CacheNamespace,
    private readonly store: CacheStore,
  ) {}

  async get<T>(key: string): Promise<T | undefined> {
    return this.store.get<T>(cacheKey(this.namespace, key));
  }

  async set<T>(key: string, value: T, ttlMs?: number): Promise<void> {
    await this.store.set(cacheKey(this.namespace, key), value, ttlMs);
  }

  async delete(key: string): Promise<boolean> {
    return this.store.delete(cacheKey(this.namespace, key));
  }

  async has(key: string): Promise<boolean> {
    return this.store.has(cacheKey(this.namespace, key));
  }

  async getOrSet<T>(key: string, producer: () => Promise<T>, ttlMs?: number): Promise<T> {
    const cached = await this.get<T>(key);
    if (cached !== undefined) return cached;
    const value = await producer();
    await this.set(key, value, ttlMs);
    return value;
  }

  stats(): CacheStats {
    return this.store.stats();
  }

  clear(): Promise<void> {
    return this.store.clear();
  }
}

/** One cache per namespace, sharing a single store. */
export class CacheManager {
  private readonly caches = new Map<CacheNamespace, Cache>();

  constructor(private readonly store: CacheStore = new MemoryCacheStore()) {}

  for(namespace: CacheNamespace): Cache {
    let cache = this.caches.get(namespace);
    if (!cache) {
      cache = new Cache(namespace, this.store);
      this.caches.set(namespace, cache);
    }
    return cache;
  }

  stats(): Record<CacheNamespace, CacheStats> {
    const result = {} as Record<CacheNamespace, CacheStats>;
    for (const [namespace, cache] of this.caches) {
      result[namespace] = cache.stats();
    }
    return result;
  }
}

export { MemoryCacheStore } from './memory.js';
export { RedisCacheStore } from './redis.js';
export * from './types.js';
