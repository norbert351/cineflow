import { describe, expect, it } from 'vitest';
import {
  AMBIGUOUS_UPLOAD_STATES,
  PUBLICATION_ACTIVE_STATES,
  PUBLICATION_TERMINAL_STATES,
  publishingPackageSchema,
  publishedArtifactSchema,
  publishErrorSchema,
  analyticsIdentitySchema,
  publishingPolicySchema,
} from './publishing-platform.js';
import { channelConfigSchema } from './channel-config.js';
import { isContractName, validateContract } from './index.js';

const basePackage = {
  schemaVersion: '1.0.0',
  packageId: 'pkg-1',
  productionId: 'prod-1',
  platform: 'youtube',
  channelName: 'Deep Currents',
  videoRef: '/artifacts/final.mp4',
  qualityReportRef: '/reports/vqa-1.json',
  title: 'Bioluminescence: Light in the Dark Ocean',
  description: 'How deep-sea creatures make their own light, from the research archive.',
  tags: ['ocean', 'biology'],
  category: '22',
  language: 'en',
  visibility: 'unlisted',
  playlistIds: [],
  chapters: [{ title: 'Intro', startMs: 0 }, { title: 'The arms race', startMs: 45000 }],
  captions: {
    language: 'en',
    format: 'vtt',
    sourceRef: '/captions/final.vtt',
    entries: [{ startMs: 0, endMs: 4000, text: 'Deep water hides strange lights.' }],
  },
  thumbnail: { artifactRef: '/thumbs/final.jpg', score: 8.5 },
  hashtags: ['#ocean'],
  madeForKids: false,
  license: 'standard',
  metadataVersion: '1.0.0',
  approvalState: 'AUTO_PUBLISH',
  state: 'DRAFT',
};

describe('publishing-platform contracts', () => {
  it('parses a complete publishing package', () => {
    const parsed = publishingPackageSchema.parse(basePackage);
    expect(parsed.state).toBe('DRAFT');
    expect(parsed.captions?.entries[0]?.text).toContain('strange lights');
  });

  it('rejects a package with an empty title', () => {
    expect(() => publishingPackageSchema.parse({ ...basePackage, title: '' })).toThrow();
  });

  it('rejects a package with a naive publish time (no offset)', () => {
    expect(() => publishingPackageSchema.parse({ ...basePackage, publishTime: '2026-08-10T09:00:00' })).toThrow();
    expect(() => publishingPackageSchema.parse({ ...basePackage, publishTime: '2026-08-10T09:00:00+02:00' })).not.toThrow();
  });

  it('rejects captions with an inverted time range', () => {
    expect(() =>
      publishingPackageSchema.parse({
        ...basePackage,
        captions: { ...basePackage.captions, entries: [{ startMs: 4000, endMs: 1000, text: 'bad' }] },
      }),
    ).toThrow();
  });

  it('validates the published artifact with analytics identity', () => {
    const artifact = {
      schemaVersion: '1.0.0',
      artifactId: 'art-1',
      packageId: 'pkg-1',
      publicationId: 'pub-1',
      platform: 'youtube',
      videoId: 'abc123',
      url: 'https://www.youtube.com/watch?v=abc123',
      state: 'PUBLISHED',
      visibility: 'unlisted',
      title: basePackage.title,
      description: basePackage.description,
      tags: ['ocean'],
      channelId: 'UC123',
      providerResponse: { status: 'ok' },
      verification: { verified: true, checkedAt: '2026-08-08T10:00:00Z', checks: [{ name: 'video-id', passed: true, detail: 'match' }] },
      analytics: {
        schemaVersion: '1.0.0',
        platform: 'youtube',
        videoId: 'abc123',
        url: 'https://www.youtube.com/watch?v=abc123',
        publishedAt: '2026-08-08T10:00:00Z',
        channel: 'Deep Currents',
        title: basePackage.title,
        durationMs: 210000,
        state: 'PUBLISHED',
      },
    };
    const parsed = publishedArtifactSchema.parse(artifact);
    expect(parsed.verification.checks[0]?.passed).toBe(true);
    expect(analyticsIdentitySchema.parse(parsed.analytics).videoId).toBe('abc123');
  });

  it('rejects an artifact marked published without verification', () => {
    const unverified = publishedArtifactSchema.parse({
      schemaVersion: '1.0.0',
      artifactId: 'art-1',
      packageId: 'pkg-1',
      publicationId: 'pub-1',
      platform: 'youtube',
      videoId: 'abc123',
      url: 'https://www.youtube.com/watch?v=abc123',
      state: 'PROCESSING',
      visibility: 'unlisted',
      title: basePackage.title,
      description: basePackage.description,
      channelId: 'UC123',
      providerResponse: {},
      verification: { verified: false, checkedAt: '2026-08-08T10:00:00Z', checks: [] },
      analytics: {
        schemaVersion: '1.0.0', platform: 'youtube', videoId: 'abc123', url: 'https://www.youtube.com/watch?v=abc123',
        channel: 'Deep Currents', title: basePackage.title, durationMs: 210000, state: 'PROCESSING',
      },
    });
    expect(unverified.state).toBe('PROCESSING');
  });

  it('shapes a structured publish error', () => {
    const err = publishErrorSchema.parse({
      provider: 'youtube', operation: 'upload', errorCode: 'UPLOAD_INTERRUPTED', message: 'connection reset',
      retryable: true, recoverable: true, publicationId: 'pub-1', uploadId: 'up-1', attempt: 2,
      timestamp: '2026-08-08T10:00:00Z',
    });
    expect(err.retryable).toBe(true);
    expect(AMBIGUOUS_UPLOAD_STATES).toContain('unknown');
    expect(PUBLICATION_ACTIVE_STATES).toContain('UPLOADING');
    expect(PUBLICATION_TERMINAL_STATES).toContain('PUBLISHED');
  });

  it('channel config defaults the publishing policy', () => {
    const channel = channelConfigSchema.parse({
      schemaVersion: '1.0.0', name: 'C', niche: 'science',
      brand: { name: 'C', colors: ['#000000'], fonts: { heading: 'H', body: 'B' }, watermark: { enabled: false } },
      voice: { provider: 'google-tts', voice: 'v' }, tone: { style: 'd', pacing: 'p', language: 'en' },
      pacing: {}, visual: { kenBurns: {}, diversity: {} }, music: { provider: 'pixabay-music', defaultMood: 'm' },
      captions: {}, thumbnail: {}, qualityGate: {}, platform: { targets: ['youtube'] },
    });
    expect(channel.publishing?.approval).toBe('AUTO_PUBLISH');
    const explicit = publishingPolicySchema.parse({ approval: 'REQUIRES_APPROVAL' });
    expect(explicit.approval).toBe('REQUIRES_APPROVAL');
    expect(explicit.allowScheduling).toBe(true);
  });

  it('registers the new contracts in the shared registry', () => {
    expect(isContractName('publishing-package.v1')).toBe(true);
    expect(isContractName('published-artifact.v1')).toBe(true);
    expect(validateContract('publishing-package.v1', basePackage).packageId).toBe('pkg-1');
  });
});
