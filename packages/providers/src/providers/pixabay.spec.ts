import { describe, expect, it, vi } from 'vitest';
import { PixabayProvider } from './pixabay.js';

function makeFetch(body: unknown, status = 200) {
  return vi.fn(async (_input: string | URL | Request, _init?: RequestInit) =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }),
  );
}

describe('PixabayProvider', () => {
  it('normalizes video search results', async () => {
    const fetchImpl = makeFetch({
      hits: [
        {
          id: 99,
          tags: 'ocean, waves',
          user: 'Pix',
          views: 12000,
          imageWidth: 1920,
          imageHeight: 1080,
          duration: 12.5,
          videos: { large: { url: 'https://cdn.pixabay.com/video/99-hd.mp4', width: 1920, height: 1080 } },
        },
      ],
    });
    const provider = new PixabayProvider({ apiKey: 'k' }, { fetchImpl });
    const results = await provider.search({ query: 'ocean', kind: 'video' });
    const item = results[0]!;
    expect(item.provider).toBe('pixabay');
    expect(item.kind).toBe('video');
    expect(item.downloadUrl).toBe('https://cdn.pixabay.com/video/99-hd.mp4');
    expect(item.durationMs).toBe(12500);
    expect(item.tags).toEqual(['ocean', 'waves']);
    expect(item.score).toBeGreaterThan(5);
    expect(fetchImpl.mock.calls[0]?.[0]).toContain('pixabay.com/api/');
  });

  it('normalizes image search results', async () => {
    const fetchImpl = makeFetch({
      hits: [{ id: 7, tags: 'mountain, lake', user: 'U', views: 100, largeImageURL: 'https://cdn.pixabay.com/photo/7.jpg' }],
    });
    const provider = new PixabayProvider({ apiKey: 'k' }, { fetchImpl });
    const results = await provider.search({ query: 'mountain', kind: 'image' });
    expect(results[0]?.kind).toBe('image');
    expect(results[0]?.downloadUrl).toBe('https://cdn.pixabay.com/photo/7.jpg');
  });

  it('normalizes 429 to retryable rate_limited', async () => {
    const fetchImpl = makeFetch({ error: 'limit' }, 429);
    const provider = new PixabayProvider({ apiKey: 'k' }, { fetchImpl, maxAttempts: 1 });
    await expect(provider.search({ query: 'x', kind: 'image' })).rejects.toMatchObject({
      code: 'rate_limited',
      retryable: true,
    });
  });

  it('normalizes 401 to permanent auth', async () => {
    const fetchImpl = makeFetch({ error: 'no' }, 401);
    const provider = new PixabayProvider({ apiKey: 'k' }, { fetchImpl, maxAttempts: 1 });
    await expect(provider.search({ query: 'x', kind: 'image' })).rejects.toMatchObject({
      code: 'auth',
      retryable: false,
    });
  });
});
