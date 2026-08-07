import { describe, expect, it } from 'vitest';
import { renderPlanSchema, renderManifestSchema, renderErrorSchema } from './render-planning.js';

const PLAN = {
  schemaVersion: '1.0.0',
  renderPlanId: 'render-plan-1',
  editPlanId: 'edit-timeline-1-v1',
  timelineId: 'timeline-1',
  project: { title: 'Deep Currents', durationMs: 10000, resolution: { width: 1920, height: 1080 }, fps: 30, aspectRatio: '16:9' },
  output: { format: 'mp4', videoCodec: 'h264', audioCodec: 'aac' },
  videoTracks: [
    { id: 'vt-1', kind: 'video', assetRef: 'pexels:a1', startMs: 0, endMs: 10000, sourceInMs: 0, sourceOutMs: 10000, transform: { scale: 1, x: 0, y: 0, rotation: 0, opacity: 1, blendMode: 'normal' }, motion: [], freezeFrameMs: undefined, speed: 1 },
  ],
  transitions: [{ id: 'tr-1', atMs: 5000, type: 'hard-cut', durationMs: 0, fromTrackId: 'vt-1', toTrackId: 'vt-2' }],
  audioTracks: [{ id: 'at-1', kind: 'voiceover', assetRef: 'vo-1', startMs: 0, endMs: 8000, volume: 1, fadeInMs: 0, fadeOutMs: 200 }],
  captions: { enabled: true, entries: [{ startMs: 0, endMs: 4000, text: 'Hello', animation: 'none' }] },
  graphics: [{ id: 'g-1', kind: 'lower-third', startMs: 1000, endMs: 6000, text: 'Deep Currents', config: { position: 'bottom-left', fontFamily: 'Inter', fontSize: 36, fontWeight: 600, color: '#ffffff', animation: 'fade-in' }, data: {} }],
  fonts: [{ family: 'Inter', weights: [400, 600], license: 'open', fallback: 'sans-serif' }],
  hashes: { editPlanHash: 'abc', configHash: 'def' },
  versions: { renderVersion: '11.0.0', provider: 'ffmpeg', providerVersion: '6.1.1' },
} as const;

describe('render planning contracts', () => {
  it('parses a complete render plan', () => {
    const parsed = renderPlanSchema.parse(PLAN);
    expect(parsed.project.resolution).toEqual({ width: 1920, height: 1080 });
    expect(parsed.videoTracks).toHaveLength(1);
  });

  it('rejects plans missing the project', () => {
    const { project: _project, ...rest } = PLAN as unknown as Record<string, unknown>;
    const result = renderPlanSchema.safeParse(rest);
    expect(result.success).toBe(false);
  });

  it('rejects unknown motion kinds', () => {
    const bad = structuredClone(PLAN);
    (bad as Record<string, unknown>).videoTracks = [
      { id: 'vt-1', kind: 'video', assetRef: 'pexels:a1', startMs: 0, endMs: 10000, motion: [{ kind: 'spin', startMs: 0, endMs: 1000 }] },
    ];
    expect(renderPlanSchema.safeParse(bad).success).toBe(false);
  });

  it('rejects transitions without a from and to track', () => {
    const bad = structuredClone(PLAN);
    (bad as Record<string, unknown>).transitions = [{ id: 'tr-1', atMs: 0, type: 'hard-cut', durationMs: 0 }];
    expect(renderPlanSchema.safeParse(bad).success).toBe(false);
  });

  it('parses a render manifest', () => {
    const manifest = {
      schemaVersion: '1.0.0',
      renderPlanId: 'render-plan-1',
      editPlanId: 'edit-timeline-1-v1',
      timelineId: 'timeline-1',
      artifact: { path: '/tmp/out.mp4', sizeBytes: 1024, durationMs: 10000, resolution: { width: 1920, height: 1080 }, fps: 30, videoCodec: 'h264', audioStreams: [{ codec: 'aac', channels: 2, sampleRate: 48000 }], hasAudio: true },
      provider: { id: 'ffmpeg', version: '11.0.0', ffmpegVersion: '6.1.1' },
      render: { version: '11.0.0', durationMs: 1200, startedAt: '2026-01-01T00:00:00Z', finishedAt: '2026-01-01T00:00:01Z' },
      validation: { passed: true, checks: [{ name: 'duration', passed: true }], checksums: { sha256: 'abcd' }, blackFrames: 0, corruptedFrames: 0, clippedSamples: 0 },
      reproducibility: { editPlanHash: 'abc', renderPlanHash: 'def', assetHashes: { 'a1': 'xyz' }, configurationHash: 'cfg', timestamp: '2026-01-01T00:00:01Z' },
    } as const;
    expect(renderManifestSchema.parse(manifest).artifact.hasAudio).toBe(true);
  });

  it('records a failed validation manifest but requires the checksum', () => {
    const manifest = {
      schemaVersion: '1.0.0',
      renderPlanId: 'render-plan-1',
      editPlanId: 'edit-timeline-1-v1',
      timelineId: 'timeline-1',
      artifact: { path: '/tmp/out.mp4', sizeBytes: 1024, durationMs: 10000, resolution: { width: 1920, height: 1080 }, fps: 30, videoCodec: 'h264', audioStreams: [], hasAudio: false },
      provider: { id: 'ffmpeg', version: '11.0.0' },
      render: { version: '11.0.0', durationMs: 1200, startedAt: '2026-01-01T00:00:00Z', finishedAt: '2026-01-01T00:00:01Z' },
      validation: { passed: false, checks: [{ name: 'duration', passed: false, detail: 'too short' }], checksums: { sha256: 'abcd' } },
      reproducibility: { editPlanHash: 'abc', renderPlanHash: 'def', assetHashes: {}, configurationHash: 'cfg', timestamp: '2026-01-01T00:00:01Z' },
    } as const;
    const parsed = renderManifestSchema.parse(manifest);
    expect(parsed.validation.passed).toBe(false);
    const missingChecksum = structuredClone(manifest);
    (missingChecksum.validation as Record<string, unknown>).checksums = {};
    expect(renderManifestSchema.safeParse(missingChecksum).success).toBe(false);
  });

  it('parses a structured render error', () => {
    const error = {
      code: 'ASSET_MISSING',
      stage: 'asset-resolution',
      asset: 'pexels:a1',
      recoverable: true,
      retryable: false,
      message: 'asset not found',
    } as const;
    const parsed = renderErrorSchema.parse(error);
    expect(parsed.code).toBe('ASSET_MISSING');
  });
});
