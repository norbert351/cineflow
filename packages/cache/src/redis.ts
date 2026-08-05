import { createHash } from 'node:crypto';
import type { CacheStats, CacheStore } from './types.js';

interface RedisLike {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, mode: string, ttlMs: number): Promise<unknown>;
  del(...keys: string[]): Promise<number>;
  exists(...keys: string[]): Promise<number>;
  flushall(): Promise<unknown>;
}

/**
 * Redis-backed cache. Values are JSON-serialized; keys are hashed so blob
 * urls and long payloads never exceed redis key limits. Shared across
 * processes, so it is the production backend.
 */
export class RedisCacheStore implements CacheStore {
  private hits = 0;
  private misses = 0;
  private sets = 0;
  private evictions = 0;

  constructor(
    private readonly redis: RedisLike,
    private readonly keyPrefix = 'cineflow:cache',
  ) {}

  private redisKey(key: string): string {
    const digest = createHash('sha256').update(key).digest('hex').slice(0, 24);
    return `${this.keyPrefix}:${digest}`;
  }

  async get<T>(key: string): Promise<T | undefined> {
    const raw = await this.redis.get(this.redisKey(key));
    if (raw === null) {
      this.misses += 1;
      return undefined;
    }
    this.hits += 1;
    return JSON.parse(raw) as T;
  }

  async set<T>(key: string, value: T, ttlMs?: number): Promise<void> {
    const ttl = ttlMs ?? 60_000;
    await this.redis.set(this.redisKey(key), JSON.stringify(value), 'PX', ttl);
    this.sets += 1;
  }

  async delete(key: string): Promise<boolean> {
    const removed = await this.redis.del(this.redisKey(key));
    return removed > 0;
  }

  async has(key: string): Promise<boolean> {
    const count = await this.redis.exists(this.redisKey(key));
    if (count > 0) return true;
    return false;
  }

  async clear(): Promise<void> {
    await this.redis.flushall();
  }

  stats(): CacheStats {
    return {
      hits: this.hits,
      misses: this.misses,
      sets: this.sets,
      evictions: this.evictions,
    };
  }
}
