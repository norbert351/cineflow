import { describe, expect, it } from 'vitest';
import {
  isProviderId,
  isToolId,
  mediaItemSchema,
  providerFailureSchema,
  providerIdSchema,
  qualityProfileSchema,
} from './provider.js';

describe('provider contracts', () => {
  it('validates provider ids against the canonical list', () => {
    expect(isProviderId('pexels')).toBe(true);
    expect(isProviderId('r2')).toBe(true);
    expect(isProviderId('firecrawl')).toBe(true);
    expect(isProviderId('hyperframes')).toBe(true);
    expect(isProviderId('not-a-provider')).toBe(false);
    expect(providerIdSchema.parse('openai')).toBe('openai');
    expect(providerIdSchema.safeParse('gemini').success).toBe(false);
    expect(providerIdSchema.safeParse('bogus').success).toBe(false);
  });

  it('validates tool ids against the canonical list', () => {
    expect(isToolId('search-stock-video')).toBe(true);
    expect(isToolId('search-web')).toBe(true);
    expect(isToolId('scrape-web')).toBe(true);
    expect(isToolId('render-timeline')).toBe(true);
    expect(isToolId('not-a-tool')).toBe(false);
  });

  it('parses a full media item and defaults tags', () => {
    const item = mediaItemSchema.parse({
      provider: 'pexels',
      providerItemId: 'vid-123',
      kind: 'video',
      url: 'https://example.com/video.mp4',
      license: 'free',
      score: 8.5,
    });
    expect(item.tags).toEqual([]);
    expect(item.width).toBeUndefined();
  });

  it('rejects media items missing required fields', () => {
    const result = mediaItemSchema.safeParse({ provider: 'pexels' });
    expect(result.success).toBe(false);
  });

  it('parses provider failures with retryability', () => {
    const failure = providerFailureSchema.parse({
      provider: 'openai',
      code: 'rate_limited',
      message: '429 too many requests',
      retryable: true,
      suggestedAction: 'back off and retry',
    });
    expect(failure.retryable).toBe(true);
  });

  it('parses quality profiles with default overall score', () => {
    const profile = qualityProfileSchema.parse({
      provider: 'pexels',
      license: 'free',
      hash: 'abc123',
    });
    expect(profile.overallScore).toBe(0);
  });
});
