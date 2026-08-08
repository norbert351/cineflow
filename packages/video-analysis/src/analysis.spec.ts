import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  audioLevels,
  colorDistance,
  detectBlackSegments,
  detectDecodeErrors,
  detectFrozenSegments,
  detectSceneChanges,
  detectSilenceSegments,
  groupRepeatedFrames,
  probeVideo,
  sampleFrameHashes,
  sampleRegionStats,
  assetColorSignature,
} from './analysis.js';
import { checkTechnical } from './technical.js';

let work: string;
let good: string;
let black: string;
let frozen: string;
let noaudio: string;
let silent: string;
let clip: string;

function render(args: string[], output: string): void {
  execFileSync('ffmpeg', [...args, '-y', output], { stdio: 'ignore' });
}

beforeAll(() => {
  work = join(tmpdir(), `va-spec-${Date.now()}`);
  mkdirSync(work, { recursive: true });
  good = join(work, 'good.mp4');
  const segA = join(work, 'a.mp4');
  const segB = join(work, 'b.mp4');
  render(['-f', 'lavfi', '-i', 'color=c=0x2233cc:s=160x90:d=1:r=24', '-c:v', 'libx264', '-pix_fmt', 'yuv420p'], segA);
  render(['-f', 'lavfi', '-i', 'color=c=0xcc3322:s=160x90:d=1:r=24', '-c:v', 'libx264', '-pix_fmt', 'yuv420p'], segB);
  writeFileSync(join(work, 'list.txt'), `file '${segA}'\nfile '${segB}'\n`);
  render(['-f', 'concat', '-safe', '0', '-i', join(work, 'list.txt'), '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest'], good);
  black = join(work, 'black.mp4');
  render(['-f', 'lavfi', '-i', 'color=c=0x2233cc:s=160x90:d=1:r=24', '-f', 'lavfi', '-i', 'color=black:s=160x90:d=1:r=24', '-f', 'lavfi', '-i', 'color=c=0xcc3322:s=160x90:d=1:r=24', '-filter_complex', '[0:v][1:v][2:v]concat=n=3:v=1:a=0[out]', '-map', '[out]', '-c:v', 'libx264', '-pix_fmt', 'yuv420p'], black);
  frozen = join(work, 'frozen.mp4');
  render(['-f', 'lavfi', '-i', 'color=c=0x22aa44:s=160x90:d=3:r=24', '-c:v', 'libx264', '-pix_fmt', 'yuv420p'], frozen);
  noaudio = join(work, 'noaudio.mp4');
  render(['-f', 'lavfi', '-i', 'testsrc=s=160x90:d=1:r=24', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-an'], noaudio);
  silent = join(work, 'silent.mp4');
  render(['-f', 'lavfi', '-i', 'color=c=0x111111:s=160x90:d=3:r=24', '-f', 'lavfi', '-i', 'anullsrc=channel_layout=stereo:sample_rate=48000:d=3', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest'], silent);
  clip = join(work, 'clip.mp4');
  render(['-f', 'lavfi', '-i', 'color=c=0x333333:s=160x90:d=1:r=24', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=1', '-filter_complex', '[1]volume=20dB[a]', '-map', '0:v', '-map', '[a]', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac'], clip);
});

afterAll(() => {
  try {
    execFileSync('rm', ['-rf', work]);
  } catch {
    // best effort
  }
});

describe('video-analysis', () => {
  it('probes container, streams, resolution, fps and duration', async () => {
    const probe = await probeVideo(good);
    expect(probe.container).toContain('mp4');
    expect(probe.durationMs).toBeGreaterThan(1500);
    expect(probe.videoStream?.width).toBe(160);
    expect(probe.videoStream?.height).toBe(90);
    expect(probe.videoStream?.fps).toBeCloseTo(24, 0);
    expect(probe.audioStream?.codec).toBe('aac');
  });

  it('detects the planned black section', async () => {
    const segments = await detectBlackSegments(black, { minDurationMs: 300 });
    expect(segments.length).toBe(1);
    expect(segments[0]?.startMs).toBeGreaterThanOrEqual(800);
    expect(segments[0]?.startMs).toBeLessThanOrEqual(1200);
    expect(segments[0]?.durationMs).toBeGreaterThanOrEqual(900);
  });

  it('detects a fully frozen clip as one frozen range', async () => {
    const segments = await detectFrozenSegments(frozen, { minDurationMs: 500, durationMs: 3000 });
    expect(segments.length).toBe(1);
    expect(segments[0]?.durationMs).toBeGreaterThanOrEqual(2500);
  });

  it('detects the hard cut via scene change detection', async () => {
    const changes = await detectSceneChanges(good, 1.0);
    expect(changes.some((seconds) => Math.abs(seconds - 1) <= 0.25)).toBe(true);
  });

  it('samples and groups frame hashes into repeated ranges', async () => {
    const hashes = await sampleFrameHashes(good, 1);
    expect(hashes.length).toBe(2);
    expect(new Set(hashes.map((h) => h.hash)).size).toBe(2);
    const ranges = groupRepeatedFrames(hashes);
    expect(ranges.length).toBe(2);
  });

  it('detects silence and audio levels including clipping', async () => {
    const silence = await detectSilenceSegments(silent, { minDurationMs: 400 });
    expect(silence.length).toBeGreaterThan(0);
    const levels = await audioLevels(good);
    expect(levels.maxVolumeDb).not.toBeNull();
    expect(levels.clipping).toBe(false);
    const clipped = await audioLevels(clip);
    expect(clipped.peakDb).toBeGreaterThan(0);
    expect(clipped.clipping).toBe(true);
  });

  it('reports decode errors on a broken path and none on a valid file', async () => {
    expect((await detectDecodeErrors(good)).errorCount).toBe(0);
    expect((await detectDecodeErrors(join(work, 'missing.mp4'))).errorCount).toBeGreaterThan(0);
  });

  it('measures region luminance and asset color signatures', async () => {
    const stats = await sampleRegionStats(good, 500, { x: 0, y: 0.8, w: 1, h: 0.2 });
    expect(stats.meanLuma).toBeGreaterThan(0);
    const sigA = await assetColorSignature(join(work, 'a.mp4'));
    const sigB = await assetColorSignature(join(work, 'b.mp4'));
    expect(colorDistance(sigA, sigB)).toBeGreaterThan(60);
    expect(sigA.b).toBeGreaterThan(sigA.r);
    expect(sigB.r).toBeGreaterThan(sigB.b);
  });

  it('checks technical expectations against the probe', async () => {
    const probe = await probeVideo(good);
    const checks = checkTechnical(probe, { width: 160, height: 90, fps: 24, durationMs: 2000, expectedCodec: 'h264', hasAudio: true });
    expect(checks.every((check) => check.passed)).toBe(true);
    const bad = checkTechnical(probe, { width: 320, height: 180, fps: 30, durationMs: 5000, hasAudio: false });
    expect(bad.filter((check) => !check.passed).length).toBeGreaterThan(2);
  });
});
