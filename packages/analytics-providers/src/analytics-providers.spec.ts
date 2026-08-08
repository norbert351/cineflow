import { describe, expect, it } from 'vitest';
import { MockAnalyticsProvider, resolveSecret, UnconfiguredAnalyticsProvider } from './provider.js';
import { YouTubeAnalyticsProvider } from './youtube.js';
import { makeSnapshot } from '@cineflow/performance';

const snapshot = makeSnapshot({
  snapshotId: 'p-1', videoId: 'v1', channelId: 'chan-a', platform: 'youtube',
  publishedAt: '2026-06-01T10:00:00Z', window: '28d',
  metrics: { impressions: 1000, views: 100 },
  retentionCurve: [{ timeMs: 0, value: 100 }],
  capturedAt: '2026-06-28T10:00:00Z', source: 'spec',
});

const credential = { envVar: 'YOUTUBE_ACCESS_TOKEN', label: 'test' };

describe('analytics providers', () => {
  it('mock provider needs no credentials', async () => {
    const provider = new MockAnalyticsProvider(() => snapshot);
    expect((await provider.status(credential)).configured).toBe(true);
    const result = await provider.fetch({ credential, videoId: 'v1', channelId: 'chan-a', window: '28d' });
    expect(result.snapshot.videoId).toBe('v1');
    expect(result.providerResponse.mocked).toBe(true);
  });

  it('unconfigured provider reports a reason and refuses to fetch', async () => {
    const provider = new UnconfiguredAnalyticsProvider();
    const status = await provider.status(credential);
    expect(status.configured).toBe(false);
    expect(status.reason).toContain('YOUTUBE_ACCESS_TOKEN');
    await expect(provider.fetch({ credential, videoId: 'v1', channelId: 'c', window: '7d' })).rejects.toThrow(/not configured/);
  });

  it('resolves secrets from the environment only', () => {
    const previous = process.env.TEST_ANALYTICS_SECRET;
    process.env.TEST_ANALYTICS_SECRET = 'value';
    try {
      expect(resolveSecret('TEST_ANALYTICS_SECRET')).toBe('value');
    } finally {
      if (previous) process.env.TEST_ANALYTICS_SECRET = previous;
      else delete process.env.TEST_ANALYTICS_SECRET;
    }
    expect(() => resolveSecret('DEFINITELY_MISSING_VAR')).toThrow(/not set/);
  });

  it('youtube provider reports unconfigured without the credential', async () => {
    const previous = process.env.YOUTUBE_ACCESS_TOKEN;
    delete process.env.YOUTUBE_ACCESS_TOKEN;
    try {
      const provider = new YouTubeAnalyticsProvider({ http: { request: async () => ({ status: 200, headers: {}, body: {} }) } });
      const status = await provider.status(credential);
      expect(status.configured).toBe(false);
    } finally {
      if (previous) process.env.YOUTUBE_ACCESS_TOKEN = previous;
    }
  });

  it('youtube provider fetches through the fake API and never echoes the token', async () => {
    process.env.YOUTUBE_ACCESS_TOKEN = 'super-secret';
    try {
      let seenAuthorization = '';
      const provider = new YouTubeAnalyticsProvider({
        http: {
          async request(input) {
            seenAuthorization = input.headers.Authorization ?? '';
            return {
              status: 200,
              headers: {},
              body: {
                columnHeaders: [{ name: 'views' }, { name: 'impressions' }],
                rows: [['1200', '20000']],
              },
            };
          },
        },
      });
      const result = await provider.fetch({ credential, videoId: 'v1', channelId: 'chan-a', window: '7d' });
      expect(seenAuthorization).toBe('Bearer super-secret');
      expect(JSON.stringify(result.providerResponse)).not.toContain('super-secret');
      expect(result.snapshot.metrics.views).toBe(1200);
      expect(result.snapshot.metrics.impressions).toBe(20000);
    } finally {
      delete process.env.YOUTUBE_ACCESS_TOKEN;
    }
  });

  it('youtube provider shapes retryable api errors', async () => {
    process.env.YOUTUBE_ACCESS_TOKEN = 'x';
    try {
      const provider = new YouTubeAnalyticsProvider({ http: { request: async () => ({ status: 429, headers: {}, body: {} }) } });
      await expect(provider.fetch({ credential, videoId: 'v1', channelId: 'c', window: '7d' })).rejects.toMatchObject({ status: 429 });
    } finally {
      delete process.env.YOUTUBE_ACCESS_TOKEN;
    }
  });
});
