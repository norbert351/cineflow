import { describe, expect, it, vi } from 'vitest';
import { CacheManager } from '@cineflow/cache';
import type { MediaItem } from '@cineflow/shared';
import { MEDIA_CACHE_TTL_MS, MediaSearchCache, mediaCacheKey } from './index.js';

const ITEM_A: MediaItem = {
  provider: 'pexels',
  providerItemId: 'a1',
  kind: 'video',
  url: 'https://example.com/a1.mp4',
  license: 'free',
  tags: ['deep ocean'],
  score: 8,
};

describe('mediaCacheKey', () => {
  it('normalizes query case and whitespace', () => {
    expect(mediaCacheKey({ query: '  Deep   OCEAN ', kind: 'video' })).toBe('stock:video:any:deep ocean');
  });

  it('includes orientation when set', () => {
    expect(mediaCacheKey({ query: 'trench', kind: 'image', orientation: 'portrait' })).toBe(
      'stock:image:portrait:trench',
    );
  });

  it('separates kinds', () => {
    expect(mediaCacheKey({ query: 'trench', kind: 'video' })).not.toBe(mediaCacheKey({ query: 'trench', kind: 'image' }));
  });
});

describe('MediaSearchCache', () => {
  it('returns cached results without calling the producer', async () => {
    const cache = new MediaSearchCache(new CacheManager().for('media'));
    const producer = vi.fn(async () => [ITEM_A]);

    const first = await cache.search({ query: 'deep ocean', kind: 'video' }, producer);
    expect(first.fromCache).toBe(false);
    expect(first.items).toEqual([ITEM_A]);
    expect(producer).toHaveBeenCalledTimes(1);

    const second = await cache.search({ query: 'deep ocean', kind: 'video' }, producer);
    expect(second.fromCache).toBe(true);
    expect(second.items).toEqual([ITEM_A]);
    expect(producer).toHaveBeenCalledTimes(1);
  });

  it('serves different keys independently', async () => {
    const cache = new MediaSearchCache(new CacheManager().for('media'));
    const producerA = vi.fn(async () => [ITEM_A]);
    const producerB = vi.fn(async () => []);
    await cache.search({ query: 'trench', kind: 'video' }, producerA);
    const miss = await cache.search({ query: 'trench', kind: 'image' }, producerB);
    expect(miss.fromCache).toBe(false);
    expect(producerB).toHaveBeenCalledTimes(1);
  });

  it('never caches producer failures', async () => {
    const cache = new MediaSearchCache(new CacheManager().for('media'));
    const failing = vi.fn(async () => {
      throw new Error('provider down');
    });
    await expect(cache.search({ query: 'trench', kind: 'video' }, failing)).rejects.toThrow('provider down');
    const succeeding = vi.fn(async () => [ITEM_A]);
    const retry = await cache.search({ query: 'trench', kind: 'video' }, succeeding);
    expect(retry.fromCache).toBe(false);
    expect(succeeding).toHaveBeenCalledTimes(1);
  });

  it('tracks hit, miss, and store stats', async () => {
    const cache = new MediaSearchCache(new CacheManager().for('media'));
    await cache.search({ query: 'trench', kind: 'video' }, async () => [ITEM_A]);
    await cache.search({ query: 'trench', kind: 'video' }, async () => [ITEM_A]);
    await cache.search({ query: 'plankton', kind: 'video' }, async () => [ITEM_A]);
    expect(cache.stats()).toEqual({ hits: 1, misses: 2, stores: 2 });
  });

  it('applies the configured TTL', async () => {
    const manager = new CacheManager();
    const cache = new MediaSearchCache(manager.for('media'), 1000);
    await cache.set({ query: 'trench', kind: 'video' }, [ITEM_A]);
    expect(await manager.for('media').get('stock:video:any:trench')).toEqual([ITEM_A]);
    expect(MEDIA_CACHE_TTL_MS).toBe(86_400_000);
  });
});
