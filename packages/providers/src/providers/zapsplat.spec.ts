import { describe, expect, it, vi } from 'vitest';
import { ZapSplatProvider } from './zapsplat.js';

describe('ZapSplatProvider', () => {
  it('searches sound effects and normalizes results to MediaItem', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          results: [
            {
              id: 'sfx-1',
              title: 'Whoosh',
              url: 'https://www.zapsplat.com/sfx/whoosh',
              download_url: 'https://www.zapsplat.com/download/whoosh.mp3',
              preview: 'https://www.zapsplat.com/preview/whoosh.mp3',
              duration: 2,
              license: 'free',
              tags: ['whoosh', 'transition'],
            },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    );
    const provider = new ZapSplatProvider({ apiKey: 'test-key' }, { fetchImpl, maxAttempts: 1 });

    const items = await provider.search({ query: 'whoosh', kind: 'sfx' });

    expect(provider.id).toBe('zapsplat');
    expect(provider.capabilities).toEqual(['sfx']);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      provider: 'zapsplat',
      providerItemId: 'sfx-1',
      kind: 'sfx',
      url: 'https://www.zapsplat.com/download/whoosh.mp3',
      downloadUrl: 'https://www.zapsplat.com/download/whoosh.mp3',
      durationMs: 2000,
      license: 'free',
      author: 'Whoosh',
      tags: ['whoosh', 'transition'],
    });

    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(url).toContain('https://www.zapsplat.com/wp-json/zapsplat/v1/search');
    expect(url).toContain('search=whoosh');
    expect(url).toContain('count=20');
    expect((init.headers as Record<string, string>).authorization).toBe('Bearer test-key');
  });

  it('accepts a bare result array and string tags', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify([
          {
            id: 5,
            title: 'Boom',
            url: 'https://www.zapsplat.com/sfx/boom',
            duration: 1,
            tags: 'boom, impact',
          },
        ]),
        { status: 200 },
      ),
    );
    const provider = new ZapSplatProvider({ apiKey: 'k' }, { fetchImpl, maxAttempts: 1 });

    const [item] = await provider.search({ query: 'boom', kind: 'sfx' });

    expect(item?.providerItemId).toBe('5');
    expect(item?.durationMs).toBe(1000);
    expect(item?.tags).toEqual(['boom', 'impact']);
  });

  it('maps a 429 response to a retryable rate_limited failure', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response('slow down', { status: 429 }));
    const provider = new ZapSplatProvider({ apiKey: 'k' }, { fetchImpl, maxAttempts: 1 });

    await expect(provider.search({ query: 'hi', kind: 'sfx' })).rejects.toMatchObject({
      provider: 'zapsplat',
      code: 'rate_limited',
      retryable: true,
    });
  });

  it('maps a 401 response to a non-retryable auth failure', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response('bad key', { status: 401 }));
    const provider = new ZapSplatProvider({ apiKey: 'k' }, { fetchImpl, maxAttempts: 1 });

    await expect(provider.search({ query: 'hi', kind: 'sfx' })).rejects.toMatchObject({
      provider: 'zapsplat',
      code: 'auth',
      retryable: false,
    });
  });
});
