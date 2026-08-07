import { describe, expect, it } from 'vitest';
import { buildArgs, validateArg, renderError, runFfmpeg } from './ffmpeg.js';

describe('ffmpeg argument validation', () => {
  it('builds a validated argv from parts', () => {
    const args = buildArgs([['-y', '-i'], ['/tmp/in.mp4'], ['-c:v', 'libx264'], ['/tmp/out.mp4']]);
    expect(args).toEqual(['-y', '-i', '/tmp/in.mp4', '-c:v', 'libx264', '/tmp/out.mp4']);
  });

  it('rejects empty arguments', () => {
    expect(() => validateArg('', 'input path')).toThrow(/non-empty/);
  });

  it('rejects control characters that break argv', () => {
    expect(() => validateArg('/tmp/x\u0000y', 'input path')).toThrow(/control characters/);
    expect(() => validateArg('a\nb', 'input path')).toThrow(/control characters/);
  });

  it('passes ffmpeg filter syntax through as safe argv elements', () => {
    expect(validateArg("[0:a]volume=0.8,adelay=100|100[mix]", 'filter graph')).toContain('adelay=100|100');
    expect(validateArg('$(not-a-shell)', 'filter graph')).toBe('$(not-a-shell)');
  });

  it('allows spaces and colons in file paths', () => {
    expect(validateArg('/tmp/my clip v2.mp4', 'output path')).toBe('/tmp/my clip v2.mp4');
  });

  it('produces structured render errors', () => {
    const error = renderError('ENCODE_FAILED', 'encode', 'x264 crashed', { command: 'ffmpeg -y -i in out', retryable: true });
    expect(error).toMatchObject({ code: 'ENCODE_FAILED', stage: 'encode', provider: 'ffmpeg', retryable: true, recoverable: true });
  });
});

describe('ffmpeg execution', () => {
  it('runs a trivial command and captures stderr', async () => {
    const result = await runFfmpeg(['-version']);
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain('ffmpeg version');
  }, 30000);

  it('reports non-zero exit codes with stderr', async () => {
    const result = await runFfmpeg(['-i', '/nonexistent-input.mp4', '-f', 'null', '-']);
    expect(result.exitCode).not.toBe(0);
    expect(result.stderr.length).toBeGreaterThan(0);
  }, 30000);

  it('tracks encode progress from stderr', async () => {
    const ratios: number[] = [];
    await runFfmpeg(
      ['-f', 'lavfi', '-i', 'testsrc=duration=1:size=64x64:rate=10', '-f', 'null', '-'],
      { durationSeconds: 1, onProgress: (p) => ratios.push(p.ratio) },
    );
    expect(ratios.length).toBeGreaterThan(0);
    expect(ratios[ratios.length - 1]).toBeGreaterThanOrEqual(0.9);
  }, 30000);
});
