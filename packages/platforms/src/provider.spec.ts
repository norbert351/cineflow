import { describe, expect, it } from 'vitest';
import { artifactStateFrom, mapProviderStatus, resolveSecret } from './provider.js';

describe('platform provider helpers', () => {
  it('maps provider statuses onto the state machine', () => {
    expect(mapProviderStatus('uploaded')).toBe('UPLOADING');
    expect(mapProviderStatus('processing')).toBe('PROCESSING');
    expect(mapProviderStatus('scheduled')).toBe('SCHEDULED');
    expect(mapProviderStatus('published')).toBe('PUBLISHED');
    expect(mapProviderStatus('failed')).toBe('FAILED');
    expect(mapProviderStatus('rejected')).toBe('FAILED');
    expect(mapProviderStatus('unknown')).toBe('UNKNOWN');
  });

  it('never reports PUBLISHED without verification', () => {
    expect(artifactStateFrom('published', false)).toBe('PROCESSING');
    expect(artifactStateFrom('published', true)).toBe('PUBLISHED');
    expect(artifactStateFrom('scheduled', true)).toBe('SCHEDULED');
  });

  it('reads secrets from the environment by name only', () => {
    const previous = process.env.TEST_PLATFORM_SECRET;
    process.env.TEST_PLATFORM_SECRET = 'env-value';
    try {
      expect(resolveSecret('TEST_PLATFORM_SECRET')).toBe('env-value');
    } finally {
      if (previous) process.env.TEST_PLATFORM_SECRET = previous;
      else delete process.env.TEST_PLATFORM_SECRET;
    }
    expect(() => resolveSecret('DEFINITELY_NOT_SET_VAR')).toThrow(/not set/);
  });
});
