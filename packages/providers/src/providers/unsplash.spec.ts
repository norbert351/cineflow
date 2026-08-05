import { describe, expect, it, vi } from 'vitest';
import { UnsplashProvider } from './unsplash.js';

function makeFetch(body: unknown, status = 200) {
  return vi.fn(async (_input: string | URL | Request, _init?: RequestInit) =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }),
  );
}

describe('UnsplashProvider', () => {
  it('normalizes photo results with sized download url', async () => {
    const fetchImpl = makeFetch({
      results: [
        {
          id: 'abc',
          alt_description: 'mountain lake at sunset',
          width: 4000,
          height: 3000,
          urls: { raw: 'https://images.unsplash.com/photo-1' },
          user: { name: 'Cam' },
          links: { html: 'https://unsplash.com/photos/abc' },
        },
      ],
    });
    const provider = new UnsplashProvider({ accessKey: 'k' }, { fetchImpl });
    const results = await provider.search({ query: 'mountain', kind: 'image' });
    const item = results[0]!;
    expect(item.provider).toBe('unsplash');
    expect(item.kind).toBe('image');
    expect(item.downloadUrl).toContain('auto=format&fit=max&w=2400');
    expect(item.author).toBe('Cam');
    expect(item.tags).toContain('mountain');
    expect(fetchImpl.mock.calls[0]?.[0]).toContain('api.unsplash.com/search/photos');
    expect(fetchImpl.mock.calls[0]?.[1]).toMatchObject({
      headers: { authorization: 'Client-ID k' },
    });
  });

  it('normalizes 429 to retryable rate_limited', async () => {
    const fetchImpl = makeFetch({ errors: ['limit'] }, 429);
    const provider = new UnsplashProvider({ accessKey: 'k' }, { fetchImpl, maxAttempts: 1 });
    await expect(provider.search({ query: 'x', kind: 'image' })).rejects.toMatchObject({
      code: 'rate_limited',
      retryable: true,
    });
  });
});
