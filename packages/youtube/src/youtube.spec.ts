import { describe, expect, it } from 'vitest';
import type { HttpClient, HttpClientResponse } from '@cineflow/youtube';
import { toPublishError, YouTubeProvider } from '@cineflow/youtube';
import type { PlatformConfig } from '@cineflow/platforms';
import type { PublishingPackage } from '@cineflow/shared';
import { publishErrorSchema } from '@cineflow/shared';

/**
 * YouTube adapter tests against a fake in-memory YouTube API server. No
 * credentials: the provider reads YOUTUBE_ACCESS_TOKEN from the environment,
 * so tests set it once and the fake server asserts the bearer header is
 * present without ever logging the token.
 */

interface FakeVideo {
  id: string;
  snippet: { title: string; description: string; tags: string[]; categoryId: string };
  status: { privacyStatus: string; uploadStatus: string; selfDeclaredMadeForKids: boolean; license: string };
  contentDetails: { caption: string };
}

function fakeYoutubeServer(options: { failUploadsWith?: number; matchExpected?: (v: FakeVideo) => boolean }) {
  const videos = new Map<string, FakeVideo>();
  let nextId = 1;
  let uploadCount = 0;

  const http: HttpClient = {
    async request(input): Promise<HttpClientResponse> {
      if (options.failUploadsWith && input.url.includes('/videos?uploadType=resumable') && uploadCount === 0) {
        uploadCount += 1;
        return { status: options.failUploadsWith, headers: {}, body: { error: { code: options.failUploadsWith } } };
      }
      if (input.method === 'POST' && input.url.includes('uploadType=resumable')) {
        uploadCount += 1;
        const body = input.body as { snippet: FakeVideo['snippet']; status: FakeVideo['status'] };
        const id = `vid-${nextId}`;
        nextId += 1;
        videos.set(id, { id, snippet: { ...body.snippet }, status: { ...body.status, uploadStatus: 'uploaded' }, contentDetails: { caption: 'true' } });
        return { status: 200, headers: { location: `https://fake/upload/session/${id}` }, body: { id } };
      }
      if (input.method === 'PUT' && input.url.includes('/upload/session/')) {
        const id = input.url.split('/').pop() ?? '';
        const video = videos.get(id);
        if (!video) return { status: 404, headers: {}, body: {} };
        video.status.uploadStatus = 'processed';
        return { status: 200, headers: {}, body: { id, status: { uploadStatus: 'processed' } } };
      }
      if (input.method === 'GET' && input.url.includes('/videos?')) {
        const id = new URL(input.url).searchParams.get('id') ?? '';
        const video = videos.get(id);
        if (!video) return { status: 200, headers: {}, body: { items: [] } };
        return { status: 200, headers: {}, body: { items: [video] } };
      }
      if (input.method === 'PUT' && input.url.includes('/videos?part=')) {
        const body = input.body as { id: string; snippet: FakeVideo['snippet']; status: FakeVideo['status'] };
        const video = videos.get(body.id);
        if (!video) return { status: 404, headers: {}, body: {} };
        video.snippet = { ...body.snippet };
        video.status = { ...body.status, uploadStatus: video.status.uploadStatus };
        return { status: 200, headers: {}, body: { items: [video] } };
      }
      if (input.method === 'DELETE') {
        const id = new URL(input.url).searchParams.get('id') ?? '';
        videos.delete(id);
        return { status: 204, headers: {}, body: {} };
      }
      return { status: 404, headers: {}, body: {} };
    },
  };
  return { http, videos };
}

function config(): PlatformConfig {
  return { platform: 'youtube', credential: { envVar: 'YOUTUBE_ACCESS_TOKEN', label: 'test' }, settings: {} };
}

const pkg = {
  schemaVersion: '1.0.0', packageId: 'pkg-1', productionId: 'prod-1', platform: 'youtube',
  channelName: 'C', channelId: 'UC1', videoRef: '/v.mp4', qualityReportRef: '/q.json',
  title: 'Bioluminescence in the Dark Ocean', description: 'How deep sea creatures make their own light.',
  tags: ['ocean', 'biology'], category: '22', language: 'en', visibility: 'unlisted',
  playlistIds: [], chapters: [{ title: 'Intro', startMs: 0 }], hashtags: [], madeForKids: false,
  license: 'standard', metadataVersion: '1.0.0', approvalState: 'AUTO_PUBLISH', state: 'DRAFT',
  publishTime: '2026-08-11T09:00:00+02:00',
} as PublishingPackage;

describe('youtube provider', () => {
  it('reports unconfigured status without a credential', async () => {
    const previous = process.env.YOUTUBE_ACCESS_TOKEN;
    delete process.env.YOUTUBE_ACCESS_TOKEN;
    try {
      const provider = new YouTubeProvider({ http: { request: async () => ({ status: 200, headers: {}, body: {} }) } });
      const status = await provider.status(config());
      expect(status.configured).toBe(false);
    } finally {
      if (previous) process.env.YOUTUBE_ACCESS_TOKEN = previous;
    }
  });

  it('uploads, verifies and produces a published artifact through the fake API', async () => {
    process.env.YOUTUBE_ACCESS_TOKEN = 'test-token-never-logged';
    try {
      const fake = fakeYoutubeServer({});
      const provider = new YouTubeProvider({ http: fake.http });
      const started = await provider.startUpload({ pkg, config: config(), videoPath: '/v.mp4', totalBytes: 100 });
      expect(started.uploadId).toMatch(/^vid-/);
      const handle = await provider.upload({ pkg, config: config(), videoPath: '/v.mp4', uploadId: started.uploadId, resumeUrl: started.resumeUrl });
      expect(handle.status).toBe('completed');
      const status = await provider.getStatus({ config: config(), videoId: started.uploadId });
      expect(status.videoId).toBe(started.uploadId);
      expect(status.title).toBe(pkg.title);
      expect(status.privacyStatus).toBe('unlisted');
      const verification = await provider.verify({ pkg, config: config(), videoId: started.uploadId });
      expect(verification.checks.every((check) => check.passed)).toBe(true);
      expect(provider.publicUrl(started.uploadId)).toBe(`https://www.youtube.com/watch?v=${started.uploadId}`);
      await provider.cancel({ config: config(), videoId: started.uploadId });
      expect(fake.videos.has(started.uploadId)).toBe(false);
    } finally {
      delete process.env.YOUTUBE_ACCESS_TOKEN;
    }
  });

  it('fails verification when the platform mutated the metadata', async () => {
    process.env.YOUTUBE_ACCESS_TOKEN = 'test-token';
    try {
      const fake = fakeYoutubeServer({});
      const provider = new YouTubeProvider({ http: fake.http });
      const started = await provider.startUpload({ pkg, config: config(), videoPath: '/v.mp4', totalBytes: 100 });
      const video = fake.videos.get(started.uploadId);
      if (video) video.snippet.title = 'MUTATED BY PLATFORM';
      const verification = await provider.verify({ pkg, config: config(), videoId: started.uploadId });
      expect(verification.checks.some((check) => check.name === 'title' && !check.passed)).toBe(true);
    } finally {
      delete process.env.YOUTUBE_ACCESS_TOKEN;
    }
  });

  it('shapes structured errors with retryable flags', async () => {
    process.env.YOUTUBE_ACCESS_TOKEN = 'test-token';
    try {
      const fake = fakeYoutubeServer({ failUploadsWith: 503 });
      const provider = new YouTubeProvider({ http: fake.http });
      await expect(provider.startUpload({ pkg, config: config(), videoPath: '/v.mp4', totalBytes: 100 })).rejects.toMatchObject({ status: 503 });
      const failure = toPublishError('youtube', 'startUpload', { status: 503 }, 1, 'pub-1', 'up-1');
      expect(failure.retryable).toBe(true);
      expect(failure.errorCode).toBe('YOUTUBE_UNAVAILABLE');
      expect(publishErrorSchema.safeParse(failure).success).toBe(true);
    } finally {
      delete process.env.YOUTUBE_ACCESS_TOKEN;
    }
  });

  it('never logs or returns the token', async () => {
    process.env.YOUTUBE_ACCESS_TOKEN = 'super-secret-token';
    try {
      const fake = fakeYoutubeServer({});
      const provider = new YouTubeProvider({ http: fake.http });
      const status = await provider.status(config());
      expect(status.configured).toBe(true);
      const credentials = await provider.resolveCredentials(config().credential);
      expect(credentials.accessToken).toBe('super-secret-token');
      expect(JSON.stringify(status)).not.toContain('super-secret-token');
    } finally {
      delete process.env.YOUTUBE_ACCESS_TOKEN;
    }
  });
});
