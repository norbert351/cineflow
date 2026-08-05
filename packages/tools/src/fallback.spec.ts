import { describe, expect, it } from 'vitest';
import { dedupeMedia, fallbackSearch, rankMedia } from './fallback.js';
import type { MediaItem } from '@cineflow/shared';

function item(provider: string, id: string, score: number, url?: string): MediaItem {
  return {
    provider: provider as MediaItem['provider'],
    providerItemId: id,
    kind: 'video',
    url: url ?? `https://cdn.example.com/${provider}/${id}`,
    license: 'free',
    tags: [],
    score,
  };
}

describe('fallbackSearch', () => {
  it('collects until enough results then stops', async () => {
    const calls: string[] = [];
    const results = await fallbackSearch(
      {
        providers: [{ id: 'pexels' }, { id: 'pixabay' }, { id: 'unsplash' }],
        enough: 4,
        limit: 4,
      },
      async (provider) => {
        calls.push(provider.id);
        return [item(provider.id, '1', 7), item(provider.id, '2', 6), item(provider.id, '3', 5)];
      },
    );
    // Two providers were enough (3 + 3 >= 4), the third is never queried.
    expect(calls).toEqual(['pexels', 'pixabay']);
    expect(results).toHaveLength(4);
  });

  it('merges, dedupes, and ranks across providers', async () => {
    const results = await fallbackSearch(
      {
        providers: [{ id: 'a' }, { id: 'b' }],
        enough: 3,
      },
      async (provider) => {
        if (provider.id === 'a') return [item('a', '1', 5), item('a', 'dup', 9, 'https://same-url')];
        return [item('b', 'dup', 8, 'https://same-url'), item('b', '2', 6)];
      },
    );
    // The shared URL appears once (a's version, first and higher score), then ranked.
    expect(results.map((r) => r.providerItemId)).toEqual(['dup', '2', '1']);
    expect(results.filter((r) => r.providerItemId === 'dup')).toHaveLength(1);
  });

  it('throws when every provider fails', async () => {
    await expect(
      fallbackSearch({ providers: [{ id: 'a' }] }, async () => {
        throw new Error('boom');
      }),
    ).rejects.toThrow(/all providers failed/);
  });
});

describe('dedupeMedia and rankMedia', () => {
  it('dedupes by provider id and by url', () => {
    const dupes = dedupeMedia([
      item('pexels', '1', 5),
      item('pexels', '1', 6),
      item('pixabay', '2', 7, 'https://same-url'),
      item('unsplash', '3', 8, 'https://same-url'),
    ]);
    expect(dupes).toHaveLength(2);
  });

  it('ranks by score descending', () => {
    const ranked = rankMedia([item('a', '1', 3), item('a', '2', 9), item('a', '3', 5)]);
    expect(ranked.map((r) => r.score)).toEqual([9, 5, 3]);
  });
});
