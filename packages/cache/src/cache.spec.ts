import { describe, expect, it, vi } from 'vitest';
import { Cache, CacheManager, MemoryCacheStore, RedisCacheStore } from './index.js';
import { cacheKey } from './types.js';

describe('MemoryCacheStore', () => {
  it('round-trips values and counts hits', async () => {
    const store = new MemoryCacheStore();
    await store.set('k', { a: 1 }, 1000);
    expect(await store.get('k')).toEqual({ a: 1 });
    expect(await store.get('missing')).toBeUndefined();
    expect(store.stats().hits).toBe(1);
    expect(store.stats().misses).toBe(1);
  });

  it('expires entries after ttl', async () => {
    vi.useFakeTimers();
    try {
      const store = new MemoryCacheStore();
      await store.set('k', 'v', 100);
      expect(await store.get('k')).toBe('v');
      vi.advanceTimersByTime(101);
      expect(await store.get('k')).toBeUndefined();
      expect(await store.has('k')).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('evicts oldest entry past max size', async () => {
    const store = new MemoryCacheStore(2);
    await store.set('a', 1);
    await store.set('b', 2);
    await store.set('c', 3);
    expect(store.size).toBe(2);
    expect(await store.get('a')).toBeUndefined();
    expect(store.stats().evictions).toBe(1);
  });

  it('delete and clear behave', async () => {
    const store = new MemoryCacheStore();
    await store.set('a', 1);
    expect(await store.delete('a')).toBe(true);
    expect(await store.delete('a')).toBe(false);
    await store.set('b', 2);
    await store.clear();
    expect(await store.get('b')).toBeUndefined();
  });
});

describe('RedisCacheStore', () => {
  function fakeRedis() {
    const map = new Map<string, string>();
    return {
      client: {
        get: vi.fn(async (k: string) => map.get(k) ?? null),
        set: vi.fn(async (k: string, v: string, _mode: string, ttl: number) => {
          map.set(k, v);
          void ttl;
        }),
        del: vi.fn(async (...keys: string[]) => {
          let n = 0;
          for (const k of keys) if (map.delete(k)) n += 1;
          return n;
        }),
        exists: vi.fn(async (...keys: string[]) => keys.filter((k) => map.has(k)).length),
        flushall: vi.fn(async () => map.clear()),
      },
      map,
    };
  }

  it('serializes and round-trips through a hashed key', async () => {
    const { client } = fakeRedis();
    const store = new RedisCacheStore(client);
    await store.set('some:long:key', { x: 42 });
    expect(await store.get('some:long:key')).toEqual({ x: 42 });
    expect(client.set).toHaveBeenCalledWith(
      expect.not.stringContaining('some:long:key'),
      JSON.stringify({ x: 42 }),
      'PX',
      60_000,
    );
  });

  it('counts misses and supports delete', async () => {
    const { client } = fakeRedis();
    const store = new RedisCacheStore(client);
    expect(await store.get('nope')).toBeUndefined();
    await store.set('k', 1);
    expect(await store.delete('k')).toBe(true);
    expect(store.stats().misses).toBe(1);
  });
});

describe('Cache and CacheManager', () => {
  it('namespaces keys per domain', async () => {
    const store = new MemoryCacheStore();
    const manager = new CacheManager(store);
    const media = manager.for('media');
    await media.set('a', 1);
    const provider = manager.for('provider');
    expect(await provider.get('a')).toBeUndefined();
    expect(await media.get('a')).toBe(1);
  });

  it('getOrSet runs the producer once', async () => {
    const cache = new Cache('llm', new MemoryCacheStore());
    const producer = vi.fn(async () => ({ text: 'result' }));
    const first = await cache.getOrSet('q', producer);
    const second = await cache.getOrSet('q', producer);
    expect(first).toEqual({ text: 'result' });
    expect(second).toEqual({ text: 'result' });
    expect(producer).toHaveBeenCalledTimes(1);
  });

  it('builds canonical cache keys', () => {
    expect(cacheKey('media', 'blob')).toBe('media:blob');
  });
});
