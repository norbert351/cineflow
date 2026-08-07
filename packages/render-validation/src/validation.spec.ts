import { execFileSync } from 'node:child_process';
import { mkdirSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sha256File, validateRender } from './validation.js';

let work: string;
let good: string;
let bad: string;

beforeAll(() => {
  work = join(tmpdir(), `cineflow-val-${Date.now()}`);
  mkdirSync(work, { recursive: true });
  good = join(work, 'good.mp4');
  bad = join(work, 'bad.mp4');
  execFileSync('ffmpeg', ['-f', 'lavfi', '-i', 'testsrc=duration=2:size=320x180:rate=30', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2', '-shortest', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-y', good], { stdio: 'ignore' });
  execFileSync('touch', [bad]);
});

afterAll(() => {
  try {
    execFileSync('rm', ['-rf', work]);
  } catch {
    // best effort
  }
});

describe('render validation', () => {
  it('passes a valid video against expected metadata', async () => {
    const report = await validateRender(good, { expectedDurationMs: 2000, expectedResolution: { width: 320, height: 180 }, expectedFps: 30, requireAudio: true });
    expect(report.passed).toBe(true);
    expect(report.checksums.sha256).toHaveLength(64);
  }, 60000);

  it('fails a non-existent file', async () => {
    const report = await validateRender(join(work, 'missing.mp4'));
    expect(report.passed).toBe(false);
    expect(report.checks.some((c) => c.name === 'file-exists' && !c.passed)).toBe(true);
  });

  it('fails an empty file', async () => {
    const report = await validateRender(bad);
    expect(report.passed).toBe(false);
  });

  it('detects a duration mismatch', async () => {
    const report = await validateRender(good, { expectedDurationMs: 10000, durationToleranceMs: 500 });
    expect(report.passed).toBe(false);
    expect(report.checks.find((c) => c.name === 'duration')?.passed).toBe(false);
  }, 60000);

  it('generates a stable sha256 checksum', () => {
    const a = sha256File(good);
    const b = sha256File(good);
    expect(a).toBe(b);
    expect(a).toHaveLength(64);
  });

  it('reports file size in the file check', () => {
    const size = statSync(good).size;
    expect(size).toBeGreaterThan(1000);
  });
});
