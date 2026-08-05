import { describe, expect, it, vi } from 'vitest';
import { PixabayMusicProvider } from './pixabay-music.js';

function hitsResponse(...hits: unknown[]): Response {
  return new Response(JSON.stringify({ hits }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}

const happyHit = {
  id: 1,
  tags: 'upbeat, happy',
  user: 'artist-name',
  audio: {
    url: 'https://cdn.pixabay.com/audio/2022/upbeat.mp3',
    duration: 60,
    width: 1920,
    height: 1080,
  },
  duration: 60,
  views: 1000,
  downloads: 100,
  likes: 10,
};

describe('PixabayMusicProvider', () => {
  it('searches music tracks and normalizes hits to MediaItem', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(hitsResponse(happyHit));
    const provider = new PixabayMusicProvider({ apiKey: 'test-key' }, { fetchImpl, maxAttempts: 1 });

    const items = await provider.search({ query: 'upbeat', kind: 'music' });

    expect(provider.id).toBe('pixabay-music');
    expect(provider.capabilities).toEqual(['music']);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      provider: 'pixabay-music',
      providerItemId: '1',
      kind: 'music',
      url: 'https://cdn.pixabay.com/audio/2022/upbeat.mp3',
      downloadUrl: 'https://cdn.pixabay.com/audio/2022/upbeat.mp3',
      durationMs: 60000,
      license: 'free',
      author: 'artist-name',
      tags: ['upbeat', 'happy'],
    });
    expect(items[0]?.score).toBeCloseTo(7.1, 5);

    const [url] = fetchImpl.mock.calls[0] as [string];
    expect(url).toContain('https://pixabay.com/api/');
    expect(url).toContain('key=test-key');
    expect(url).toContain('q=upbeat');
    expect(url).toContain('per_page=20');
    expect(url).toContain('category=music');
  });

  it('constructs a cdn url when the audio object is absent', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(hitsResponse({ id: 7, duration: 5, views: 0 }));
    const provider = new PixabayMusicProvider({ apiKey: 'k' }, { fetchImpl, maxAttempts: 1 });

    const [item] = await provider.search({ query: 'calm', kind: 'music' });

    expect(item?.url).toBe('https://cdn.pixabay.com/audio/7.mp3');
    expect(item?.durationMs).toBe(5000);
    expect(item?.score).toBe(5);
  });

  it('filters out tracks longer than durationMaxMs', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(hitsResponse({ id: 1, duration: 60 }, { id: 2, duration: 120 }));
    const provider = new PixabayMusicProvider({ apiKey: 'k' }, { fetchImpl, maxAttempts: 1 });

    const items = await provider.search({ query: 'loop', kind: 'music', durationMaxMs: 60000 });

    expect(items.map((item) => item.providerItemId)).toEqual(['1']);
  });

  it('maps a 429 response to a retryable rate_limited failure', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response('slow down', { status: 429 }));
    const provider = new PixabayMusicProvider({ apiKey: 'k' }, { fetchImpl, maxAttempts: 1 });

    await expect(provider.search({ query: 'hi', kind: 'music' })).rejects.toMatchObject({
      provider: 'pixabay-music',
      code: 'rate_limited',
      retryable: true,
    });
  });

  it('maps a 401 response to a non-retryable auth failure', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response('bad key', { status: 401 }));
    const provider = new PixabayMusicProvider({ apiKey: 'k' }, { fetchImpl, maxAttempts: 1 });

    await expect(provider.search({ query: 'hi', kind: 'music' })).rejects.toMatchObject({
      provider: 'pixabay-music',
      code: 'auth',
      retryable: false,
    });
  });
});
