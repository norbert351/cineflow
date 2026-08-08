import { describe, expect, it } from 'vitest';
import { analyticsIdentityFrom, InMemoryAnalyticsStore } from './analytics.js';

describe('analytics foundation', () => {
  it('records and retrieves a publication identity', async () => {
    const store = new InMemoryAnalyticsStore();
    const identity = analyticsIdentityFrom({
      platform: 'youtube',
      videoId: 'vid-1',
      url: 'https://www.youtube.com/watch?v=vid-1',
      publishedAt: '2026-08-08T10:00:00Z',
      channel: 'Deep Currents',
      title: 'Bioluminescence in the Dark Ocean',
      thumbnailRef: '/thumbs/t.jpg',
      durationMs: 210000,
      state: 'PUBLISHED',
    });
    const recorded = await store.recordPublication(identity);
    expect(recorded.videoId).toBe('vid-1');
    const fetched = await store.getPublication('youtube', 'vid-1');
    expect(fetched?.title).toBe('Bioluminescence in the Dark Ocean');
    expect(fetched?.url).toContain('vid-1');
    expect(await store.getPublication('youtube', 'missing')).toBeUndefined();
  });

  it('rejects identities without a video id', () => {
    expect(() =>
      analyticsIdentityFrom({
        platform: 'youtube', videoId: '', url: 'https://www.youtube.com/watch?v=x', channel: 'C',
        title: 'T', durationMs: 1000, state: 'PUBLISHED',
      }),
    ).toThrow();
  });
});
