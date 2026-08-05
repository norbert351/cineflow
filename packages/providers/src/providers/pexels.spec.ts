import { describe, expect, it, vi } from 'vitest';
import { PexelsProvider } from './pexels.js';

function makeFetch(body: unknown, status = 200) {
  return vi.fn(async (_input: string | URL | Request, _init?: RequestInit) =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }),
  );
}

describe('PexelsProvider', () => {
  it('normalizes video search results', async () => {
    const fetchImpl = makeFetch({
      videos: [
        {
          id: 42,
          url: 'https://www.pexels.com/video/42/',
          width: 1920,
          height: 1080,
          duration: 8.5,
          image: 'https://images.pexels.com/video/42.jpg',
          user: { name: 'Jane Doe' },
          video_files: [{ link: 'https://videos.pexels.com/42-hd.mp4', quality: 'hd', width: 1920, height: 1080 }],
        },
      ],
    });
    const provider = new PexelsProvider({ apiKey: 'k' }, { fetchImpl });
    const results = await provider.search({ query: 'ocean', kind: 'video', limit: 5 });
    expect(results).toHaveLength(1);
    const item = results[0]!;
    expect(item.provider).toBe('pexels');
    expect(item.kind).toBe('video');
    expect(item.downloadUrl).toBe('https://videos.pexels.com/42-hd.mp4');
    expect(item.durationMs).toBe(8500);
    expect(item.author).toBe('Jane Doe');
    expect(item.license).toBe('free');
    expect(fetchImpl.mock.calls[0]?.[0]).toContain('api.pexels.com/videos/search');
  });

  it('normalizes photo search results', async () => {
    const fetchImpl = makeFetch({
      photos: [
        {
          id: 7,
          url: 'https://www.pexels.com/photo/7/',
          photographer: 'John',
          width: 4000,
          height: 3000,
          alt: 'mountain lake',
          src: { large2x: 'https://images.pexels.com/7-large.jpg' },
        },
      ],
    });
    const provider = new PexelsProvider({ apiKey: 'k' }, { fetchImpl });
    const results = await provider.search({ query: 'mountain', kind: 'image' });
    expect(results[0]?.kind).toBe('image');
    expect(results[0]?.downloadUrl).toBe('https://images.pexels.com/7-large.jpg');
    expect(results[0]?.width).toBe(4000);
    expect(results[0]?.tags).toEqual(['mountain lake']);
  });

  it('normalizes 429 to retryable rate_limited', async () => {
    const fetchImpl = makeFetch({ error: 'limit' }, 429);
    const provider = new PexelsProvider({ apiKey: 'k' }, { fetchImpl, maxAttempts: 1 });
    await expect(provider.search({ query: 'x', kind: 'image' })).rejects.toMatchObject({
      code: 'rate_limited',
      retryable: true,
    });
  });

  it('normalizes 401 to permanent auth', async () => {
    const fetchImpl = makeFetch({ error: 'no' }, 401);
    const provider = new PexelsProvider({ apiKey: 'k' }, { fetchImpl, maxAttempts: 1 });
    await expect(provider.search({ query: 'x', kind: 'image' })).rejects.toMatchObject({
      code: 'auth',
      retryable: false,
    });
  });
});
