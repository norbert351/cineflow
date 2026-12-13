import { describe, expect, it } from 'vitest';
import { YouTubeDataApi, YouTubeDataApiError } from './youtube-data-api.js';

describe('YouTubeDataApi', () => {
  it('collects search metadata and charges 100 quota units once when cached', async () => {
    let calls = 0;
    const api = new YouTubeDataApi({
      apiKey: 'test-key', dailyBudget: 100,
      fetcher: async () => {
        calls += 1;
        return new Response(JSON.stringify({ items: [{ id: { videoId: 'v1' }, snippet: { channelId: 'c1' } }] }), { status: 200 });
      },
    });
    const first = await api.searchVideos('sample niche');
    const second = await api.searchVideos('sample niche');
    expect(first.videoIds).toEqual(['v1']);
    expect(second.videoIds).toEqual(['v1']);
    expect(calls).toBe(1);
    expect(api.quota().unitsUsed).toBe(100);
  });

  it('blocks a search before making a request when the daily quota is exhausted', async () => {
    let calls = 0;
    const api = new YouTubeDataApi({ apiKey: 'test-key', dailyBudget: 99, fetcher: async () => {
      calls += 1;
      return new Response(JSON.stringify({ items: [] }), { status: 200 });
    } });
    await expect(api.searchVideos('sample niche')).rejects.toBeInstanceOf(YouTubeDataApiError);
    expect(calls).toBe(0);
  });

  it('batches video detail requests in groups of 50', async () => {
    const urls: string[] = [];
    const api = new YouTubeDataApi({ apiKey: 'test-key', fetcher: async (input) => {
      urls.push(String(input));
      return new Response(JSON.stringify({ items: [] }), { status: 200 });
    } });
    await api.getVideos(Array.from({ length: 51 }, (_, i) => `video-${i}`));
    expect(urls).toHaveLength(2);
    expect(api.quota().unitsUsed).toBe(2);
  });

  it('resets its in-process quota counter when the UTC date changes', async () => {
    let current = new Date('2026-12-13T23:59:00.000Z');
    const api = new YouTubeDataApi({ apiKey: 'test-key', dailyBudget: 100, now: () => current, fetcher: async () =>
      new Response(JSON.stringify({ items: [] }), { status: 200 }) });
    await api.searchVideos('sample niche');
    expect(api.quota().unitsUsed).toBe(100);
    current = new Date('2026-12-14T00:01:00.000Z');
    expect(api.quota().unitsUsed).toBe(0);
  });
});
