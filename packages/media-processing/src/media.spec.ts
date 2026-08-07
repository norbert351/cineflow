import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FsProcessingCache, cacheKey, convertMedia, extractAudio, extractFrame, scaleMedia, trimMedia } from './media.js';

let work: string;
let fixture: string;

beforeAll(() => {
  work = join(tmpdir(), `cineflow-media-${Date.now()}`);
  mkdirSync(work, { recursive: true });
  fixture = join(work, 'fixture.mp4');
  execFileSync('ffmpeg', ['-f', 'lavfi', '-i', 'testsrc=duration=3:size=640x360:rate=24', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=3', '-shortest', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-y', fixture], { stdio: 'ignore' });
});

afterAll(() => {
  try {
    execFileSync('rm', ['-rf', work]);
  } catch {
    // best effort
  }
});

describe('media processing', () => {
  it('computes deterministic cache keys', () => {
    const a = cacheKey('trim', fixture, { sourceInMs: 0, durationMs: 1000 });
    const b = cacheKey('trim', fixture, { durationMs: 1000, sourceInMs: 0 });
    expect(a).toBe(b);
    expect(cacheKey('trim', fixture, { sourceInMs: 500, durationMs: 1000 })).not.toBe(a);
  });

  it('caches processed media by key', async () => {
    const cache = new FsProcessingCache(join(work, 'cache'));
    const result = await trimMedia(fixture, work, { sourceInMs: 0, durationMs: 500 }, cache);
    expect(result.output).toContain('trim:');
    const second = await trimMedia(fixture, work, { sourceInMs: 0, durationMs: 500 }, cache);
    expect(second.output).toBe(result.output);
  }, 60000);

  it('trims a real segment', async () => {
    const { probeMedia } = await import('@cineflow/ffmpeg');
    const result = await trimMedia(fixture, work, { sourceInMs: 0, durationMs: 1000 });
    const probe = await probeMedia(result.output);
    const format = probe.format as { duration?: string };
    const duration = Number(format.duration ?? 0);
    expect(duration).toBeGreaterThan(0.9);
    expect(duration).toBeLessThan(1.3);
  }, 60000);

  it('extracts a frame', async () => {
    const { statSync } = await import('node:fs');
    const result = await extractFrame(fixture, work, { atMs: 500 });
    expect(statSync(result.output).size).toBeGreaterThan(1000);
  }, 60000);

  it('extracts audio', async () => {
    const { probeMedia } = await import('@cineflow/ffmpeg');
    const result = await extractAudio(fixture, work, { sampleRate: 48000, channels: 2 });
    const probe = await probeMedia(result.output);
    const streams = probe.streams as Array<{ codec_type?: string }>;
    expect(streams.some((s) => s.codec_type === 'audio')).toBe(true);
  }, 60000);

  it('scales to a target resolution', async () => {
    const { probeMedia } = await import('@cineflow/ffmpeg');
    const result = await scaleMedia(fixture, work, { width: 320, height: 180 });
    const probe = await probeMedia(result.output);
    const video = (probe.streams as Array<{ codec_type?: string; width?: number; height?: number }>).find((s) => s.codec_type === 'video');
    expect(video?.width).toBe(320);
    expect(video?.height).toBe(180);
  }, 60000);

  it('converts to the final format with fps normalization', async () => {
    const { probeMedia } = await import('@cineflow/ffmpeg');
    const result = await convertMedia(fixture, work, { format: 'mp4', videoCodec: 'h264', audioCodec: 'aac', fps: 30, width: 320, height: 180, crf: 23, preset: 'veryfast' });
    const probe = await probeMedia(result.output);
    const video = (probe.streams as Array<{ codec_type?: string; avg_frame_rate?: string }>).find((s) => s.codec_type === 'video');
    const [num = 0, den = 1] = String(video?.avg_frame_rate ?? '0/1').split('/').map(Number);
    expect(num / den).toBeCloseTo(30, 0);
  }, 60000);
});
