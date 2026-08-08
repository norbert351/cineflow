import { describe, expect, it } from 'vitest';
import type { PlatformConfig, PublishingProvider, UploadHandle, UploadStartResult } from '@cineflow/platforms';
import type { PublishingPackage } from '@cineflow/shared';
import { idempotencyKeyFor, InMemoryUploadStore, shouldRetry, UploadManager, uploadFinished } from './upload.js';
import { publishErrorSchema } from '@cineflow/shared';

const pkg = {
  schemaVersion: '1.0.0', packageId: 'pkg-1', productionId: 'prod-1', platform: 'youtube',
  channelName: 'C', channelId: 'UC1', videoRef: '/v.mp4', qualityReportRef: '/q.json',
  title: 'T', description: 'D', tags: [], category: '22', language: 'en', visibility: 'unlisted',
  playlistIds: [], chapters: [], hashtags: [], madeForKids: false, license: 'standard',
  metadataVersion: '1.0.0', approvalState: 'AUTO_PUBLISH', state: 'DRAFT',
} as PublishingPackage;

const config: PlatformConfig = { platform: 'youtube', credential: { envVar: 'YOUTUBE_ACCESS_TOKEN', label: 'test' }, settings: {} };

function providerWith(input: { uploads: number; failFirst?: boolean; knownVideoIdAfterFirst?: boolean }): PublishingProvider {
  let calls = 0;
  return {
    id: 'youtube',
    status: async () => ({ configured: true }),
    resolveCredentials: async () => ({ accessToken: 'x' }),
    startUpload: async (): Promise<UploadStartResult> => {
      calls += 1;
      if (input.failFirst && calls === 1) {
        const error = new Error('connection reset') as Error & { status: number };
        error.status = 503;
        throw error;
      }
      return { uploadId: `up-${calls}`, resumeUrl: 'https://fake/resume/1', status: 'uploaded', providerResponse: {} };
    },
    upload: async (): Promise<UploadHandle> => ({ uploadId: 'up-1', publicationId: 'pkg-1', bytesUploaded: 100, totalBytes: 100, progress: 1, status: 'completed' }),
    getStatus: async () => (input.knownVideoIdAfterFirst ? { videoId: 'v1', url: 'https://youtube.com/watch?v=v1', status: 'published', providerResponse: {} } : { videoId: '', url: '', status: 'unknown', providerResponse: {} }),
    updateMetadata: async () => ({ providerResponse: {} }),
    publish: async () => ({ providerResponse: {} }),
    verify: async () => ({ videoId: 'v1', url: 'https://youtube.com/watch?v=v1', status: 'published', checks: [], providerResponse: {} }),
    publicUrl: (id) => `https://youtube.com/watch?v=${id}`,
    cancel: async () => ({ providerResponse: {} }),
  };
}

describe('upload lifecycle', () => {
  it('produces a deterministic idempotency key', () => {
    expect(idempotencyKeyFor(pkg, '/v.mp4')).toBe(idempotencyKeyFor(pkg, '/v.mp4'));
    expect(idempotencyKeyFor(pkg, '/v.mp4')).not.toBe(idempotencyKeyFor(pkg, '/other.mp4'));
    expect(idempotencyKeyFor(pkg, '/v.mp4')).toMatch(/^up-prod-1-/);
  });

  it('completes a clean upload', async () => {
    const manager = new UploadManager({ provider: providerWith({ uploads: 1 }), config, store: new InMemoryUploadStore() });
    const session = await manager.run(pkg, '/v.mp4');
    expect(uploadFinished(session)).toBe(true);
    expect(session.phase).toBe('COMPLETED');
    expect(session.attempts).toBe(1);
  });

  it('retries a retryable failure', async () => {
    const manager = new UploadManager({ provider: providerWith({ uploads: 2, failFirst: true }), config, store: new InMemoryUploadStore(), policy: { maxRetries: 2 } });
    const session = await manager.run(pkg, '/v.mp4');
    expect(uploadFinished(session)).toBe(true);
    expect(session.retries).toBe(1);
  });

  it('fails when retries are exhausted', async () => {
    const flaky = providerWith({ uploads: 1, failFirst: true });
    // always fail: startUpload throws on every call
    const alwaysFail: PublishingProvider = {
      ...flaky,
      startUpload: async () => {
        const error = new Error('connection reset') as Error & { status: number };
        error.status = 503;
        throw error;
      },
    };
    const manager = new UploadManager({ provider: alwaysFail, config, store: new InMemoryUploadStore(), policy: { maxRetries: 1 } });
    const session = await manager.run(pkg, '/v.mp4');
    expect(session.phase).toBe('FAILED');
    expect(session.error?.retryable).toBe(true);
  });

  it('is idempotent: a completed upload is never re-run', async () => {
    const store = new InMemoryUploadStore();
    const manager = new UploadManager({ provider: providerWith({ uploads: 2 }), config, store });
    const first = await manager.run(pkg, '/v.mp4');
    expect(first.phase).toBe('COMPLETED');
    const second = await manager.run(pkg, '/v.mp4');
    expect(second.phase).toBe('COMPLETED');
    expect(second.attempts).toBe(1);
  });

  it('verifies with the provider before retrying an ambiguous upload', async () => {
    const store = new InMemoryUploadStore();
    // Session already exists in STARTED state with a video id known to the provider.
    await store.save({
      uploadId: idempotencyKeyFor(pkg, '/v.mp4'), publicationId: 'pkg-1', provider: 'youtube',
      phase: 'STARTED', bytesUploaded: 0, totalBytes: 0, progress: 0, retries: 0, attempts: 1,
      createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
    });
    const manager = new UploadManager({ provider: providerWith({ uploads: 1, knownVideoIdAfterFirst: true }), config, store });
    const session = await manager.run(pkg, '/v.mp4');
    // The provider knows the video: recovered, no duplicate upload.
    expect(session.phase).toBe('VERIFIED');
    expect(session.videoId).toBe('v1');
  });

  it('shapes structured upload errors', () => {
    const retryable = publishErrorSchema.parse({ provider: 'youtube', operation: 'upload', errorCode: 'UPLOAD_RETRYABLE', message: 'timeout', retryable: true, recoverable: true, publicationId: 'p', uploadId: 'u', attempt: 1, timestamp: new Date().toISOString() });
    expect(shouldRetry(retryable, { maxRetries: 2 })).toBe(true);
    expect(shouldRetry(retryable, { maxRetries: 0 })).toBe(false);
    const fatal = publishErrorSchema.parse({ provider: 'youtube', operation: 'upload', errorCode: 'UPLOAD_FAILED', message: 'rejected', retryable: false, recoverable: false, attempt: 1, timestamp: new Date().toISOString() });
    expect(shouldRetry(fatal)).toBe(false);
  });
});
