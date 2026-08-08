import { describe, expect, it } from 'vitest';
import type { PlatformConfig, PublishingProvider, VerificationResult } from '@cineflow/platforms';
import type { PublishingPackage } from '@cineflow/shared';
import { canTransition, InvalidTransitionError, transition, verifyPublication, publicationFailure } from './publication.js';

const basePackage = {
  schemaVersion: '1.0.0', packageId: 'pkg-1', productionId: 'prod-1', platform: 'youtube',
  channelName: 'Deep Currents', channelId: 'UC1', videoRef: '/v.mp4', qualityReportRef: '/q.json',
  title: 'T', description: 'D', tags: [], category: '22', language: 'en', visibility: 'unlisted',
  playlistIds: [], chapters: [], hashtags: [], madeForKids: false, license: 'standard',
  metadataVersion: '1.0.0', approvalState: 'AUTO_PUBLISH', state: 'DRAFT',
} as PublishingPackage;

function providerWith(verifyResult: VerificationResult): PublishingProvider {
  return {
    id: 'youtube',
    status: async () => ({ configured: true }),
    resolveCredentials: async () => ({ accessToken: 'x' }),
    startUpload: async () => ({ uploadId: 'up-1', status: 'uploaded', providerResponse: {} }),
    upload: async () => ({ uploadId: 'up-1', publicationId: 'pkg-1', bytesUploaded: 0, totalBytes: 0, progress: 1, status: 'completed' }),
    getStatus: async () => ({ videoId: 'v1', url: 'https://youtube.com/watch?v=v1', status: 'published', privacyStatus: 'unlisted', providerResponse: {} }),
    updateMetadata: async () => ({ providerResponse: {} }),
    publish: async () => ({ providerResponse: {} }),
    verify: async () => verifyResult,
    publicUrl: (id) => `https://youtube.com/watch?v=${id}`,
    cancel: async () => ({ providerResponse: {} }),
  };
}

const config: PlatformConfig = { platform: 'youtube', credential: { envVar: 'YOUTUBE_ACCESS_TOKEN', label: 'test' }, settings: {} };

describe('publication state machine', () => {
  it('follows the happy path', () => {
    expect(canTransition('DRAFT', 'READY')).toBe(true);
    expect(canTransition('QUEUED', 'UPLOADING')).toBe(true);
    expect(canTransition('UPLOADING', 'PROCESSING')).toBe(true);
    expect(canTransition('PROCESSING', 'PUBLISHED')).toBe(true);
  });

  it('rejects invalid transitions', () => {
    expect(canTransition('DRAFT', 'PUBLISHED')).toBe(false);
    expect(() => transition('PUBLISHED', 'UPLOADING')).toThrow(InvalidTransitionError);
    expect(() => transition('CANCELLED', 'READY')).toThrow(InvalidTransitionError);
  });

  it('never publishes from terminal states', () => {
    expect(canTransition('FAILED', 'PUBLISHED')).toBe(false);
    expect(canTransition('CANCELLED', 'PUBLISHED')).toBe(false);
  });
});

describe('publication verification', () => {
  it('marks an artifact PUBLISHED only when all checks pass', async () => {
    const outcome = await verifyPublication(
      { provider: providerWith({ videoId: 'v1', url: 'https://youtube.com/watch?v=v1', status: 'published', checks: [
        { name: 'video-id', passed: true, detail: 'ok' }, { name: 'title', passed: true, detail: 'ok' },
        { name: 'description', passed: true, detail: 'ok' }, { name: 'visibility', passed: true, detail: 'ok' },
      ], providerResponse: {} }), config },
      basePackage, 'v1',
    );
    expect(outcome.verified).toBe(true);
    expect(outcome.artifact.state).toBe('PUBLISHED');
    expect(outcome.artifact.verification.checks.length).toBe(4);
  });

  it('keeps an artifact out of PUBLISHED when verification fails', async () => {
    const outcome = await verifyPublication(
      { provider: providerWith({ videoId: 'v1', url: 'https://youtube.com/watch?v=v1', status: 'published', checks: [
        { name: 'video-id', passed: true, detail: 'ok' }, { name: 'title', passed: false, detail: 'title mismatch' },
      ], providerResponse: {} }), config },
      basePackage, 'v1',
    );
    expect(outcome.verified).toBe(false);
    expect(outcome.artifact.state).not.toBe('PUBLISHED');
  });
});

describe('publication failures', () => {
  it('shapes structured failures without secrets', () => {
    const failure = publicationFailure({ provider: 'youtube', operation: 'upload', error: new Error('connection reset'), attempt: 2, publicationId: 'pkg-1', uploadId: 'up-1' });
    expect(failure.retryable).toBe(true);
    expect(failure.provider).toBe('youtube');
    expect(JSON.stringify(failure)).not.toContain('token');
  });

  it('marks non-retryable failures', () => {
    const failure = publicationFailure({ provider: 'youtube', operation: 'metadata', error: new Error('bad request'), attempt: 1 });
    expect(failure.retryable).toBe(false);
    expect(failure.recoverable).toBe(false);
  });
});
