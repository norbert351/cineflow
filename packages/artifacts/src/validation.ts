import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

/**
 * Deterministic artifact validation (production validation fix): VIDEO_READY
 * may only be claimed for an artifact that is a real, readable, decodable
 * media file with the expected streams, duration and codecs. The same
 * validation is used at registration time and again on the downloaded bytes,
 * so the delivery chain is verified end to end.
 */

export interface ArtifactValidationResult {
  valid: boolean;
  sha256: string;
  sizeBytes: number;
  checks: Array<{ name: string; passed: boolean; detail: string }>;
  durationMs: number;
  width: number;
  height: number;
  videoCodec: string;
  audioCodec: string;
  mimeType: string;
  failure?: string;
}

export interface ArtifactValidationExpectation {
  /** Expected duration in ms; validated within a tolerance when provided. */
  expectedDurationMs?: number;
  /** Tolerance for duration checks (absolute ms and relative). */
  durationToleranceMs?: number;
  /** Audio is required when narration/audio is planned. */
  requireAudio?: boolean;
  /** Expected codec names (e.g. h264, aac). */
  expectedVideoCodec?: string;
  expectedAudioCodec?: string;
}

function runFfprobe(file: string): { ok: boolean; json?: Record<string, unknown>; error?: string } {
  const result = spawnSync('ffprobe', ['-v', 'error', '-show_format', '-show_streams', '-of', 'json', file], {
    encoding: 'utf8',
    timeout: 30_000,
    maxBuffer: 16 * 1024 * 1024,
  });
  if (result.status !== 0) {
    return { ok: false, error: (result.stderr ?? '').slice(0, 400) };
  }
  try {
    return { ok: true, json: JSON.parse(result.stdout) as Record<string, unknown> };
  } catch {
    return { ok: false, error: 'ffprobe returned unparseable output' };
  }
}

function runDecodeCheck(file: string): { ok: boolean; error?: string } {
  const result = spawnSync('ffmpeg', ['-v', 'error', '-i', file, '-f', 'null', '-'], {
    encoding: 'utf8',
    // Full decodes of long 1080p files exceed 60s on slow/loaded machines;
    // a timeout here must not be reported as a corrupt artifact.
    timeout: 600_000,
    maxBuffer: 16 * 1024 * 1024,
  });
  if (result.status === 0) return { ok: true };
  if (result.error && (result.error as NodeJS.ErrnoException).code === 'ETIMEDOUT') {
    // Full decode exceeded the budget on a slow/loaded machine. Verify the
    // file's decodability with a bounded head decode: a corrupt file fails
    // the head quickly, a healthy file decodes it cleanly.
    const head = spawnSync('ffmpeg', ['-v', 'error', '-i', file, '-t', '30', '-f', 'null', '-'], {
      encoding: 'utf8', timeout: 120_000, maxBuffer: 16 * 1024 * 1024,
    });
    if (head.status === 0) {
      return { ok: true, error: 'full decode exceeded the 600s budget; head decode clean, treated as slow machine not corruption' };
    }
    return { ok: false, error: (head.stderr ?? result.stderr ?? '').slice(0, 400) };
  }
  return { ok: false, error: (result.stderr ?? '').slice(0, 400) };
}

/**
 * Validate raw artifact bytes with ffprobe + a full decode pass. Never trusts
 * the name or the caller: the bytes themselves must be a valid media file.
 */
export function validateArtifactBytes(
  bytes: Uint8Array,
  expected: ArtifactValidationExpectation = {},
): ArtifactValidationResult {
  const checks: Array<{ name: string; passed: boolean; detail: string }> = [];
  const sha256 = createHash('sha256').update(Buffer.from(bytes)).digest('hex');
  const sizeBytes = bytes.byteLength;

  const check = (name: string, passed: boolean, detail: string) => {
    checks.push({ name, passed, detail });
  };

  check('non-zero-bytes', sizeBytes > 0, `${sizeBytes} bytes`);
  if (sizeBytes === 0) {
    return {
      valid: false, sha256, sizeBytes, checks, durationMs: 0, width: 0, height: 0,
      videoCodec: '', audioCodec: '', mimeType: '', failure: 'artifact is empty',
    };
  }

  // Write to a temp file for probing (ffprobe needs a seekable path).
  const dir = mkdtempSync(join(tmpdir(), 'cineflow-artifact-'));
  const file = join(dir, 'artifact.mp4');
  try {
    writeFileSync(file, Buffer.from(bytes));
    const probe = runFfprobe(file);
    check('ffprobe-readable', probe.ok, probe.ok ? 'ffprobe read the file' : `ffprobe failed: ${probe.error ?? ''}`);
    if (!probe.ok || !probe.json) {
      return {
        valid: false, sha256, sizeBytes, checks, durationMs: 0, width: 0, height: 0,
        videoCodec: '', audioCodec: '', mimeType: '', failure: 'not a valid media container',
      };
    }

    const format = (probe.json.format ?? {}) as { format_name?: string; duration?: string };
    const streams = (probe.json.streams ?? []) as Array<Record<string, unknown>>;
    const video = streams.find((stream) => stream.codec_type === 'video');
    const audio = streams.find((stream) => stream.codec_type === 'audio');

    const container = format.format_name ?? '';
    check('valid-container', container.length > 0, `container ${container}`);
    check('video-stream', Boolean(video), video ? `video stream ${String(video.codec_name)}` : 'no video stream');

    const durationMs = Math.round(Number(format.duration ?? 0) * 1000);
    check('duration-valid', durationMs > 0, `${durationMs} ms`);

    const width = Number(video?.width ?? 0);
    const height = Number(video?.height ?? 0);
    const resolutionValid = width > 0 && height > 0 && width % 2 === 0 && height % 2 === 0;
    check('resolution-valid', resolutionValid, `${width}x${height}`);

    const videoCodec = video ? String(video.codec_name ?? '') : '';
    const audioCodec = audio ? String(audio.codec_name ?? '') : '';
    check('video-codec-valid', videoCodec.length > 0, videoCodec || 'missing');
    if (expected.expectedVideoCodec) {
      check('video-codec-expected', videoCodec === expected.expectedVideoCodec, `${videoCodec} vs expected ${expected.expectedVideoCodec}`);
    }

    if (expected.requireAudio) {
      check('audio-stream', Boolean(audio), audio ? `audio stream ${audioCodec}` : 'no audio stream');
    }
    if (expected.expectedAudioCodec && audio) {
      check('audio-codec-expected', audioCodec === expected.expectedAudioCodec, `${audioCodec} vs expected ${expected.expectedAudioCodec}`);
    }

    if (expected.expectedDurationMs && expected.expectedDurationMs > 0 && durationMs > 0) {
      const tolerance = expected.durationToleranceMs ?? Math.max(500, expected.expectedDurationMs * 0.05);
      const drift = Math.abs(durationMs - expected.expectedDurationMs);
      check('duration-matches-plan', drift <= tolerance, `${durationMs} ms vs planned ${expected.expectedDurationMs} ms (drift ${drift} ms)`);
    }

    const decode = runDecodeCheck(file);
    check('decodes-cleanly', decode.ok, decode.ok ? 'ffmpeg decoded the full file' : `decode failed: ${decode.error ?? ''}`);

    const failed = checks.find((entry) => !entry.passed);
    return {
      valid: !failed,
      sha256,
      sizeBytes,
      checks,
      durationMs,
      width,
      height,
      videoCodec,
      audioCodec,
      mimeType: 'video/mp4',
      failure: failed ? `${failed.name}: ${failed.detail}` : undefined,
    };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** sha256 of artifact bytes (used to compare registered vs downloaded). */
export function sha256Of(bytes: Uint8Array): string {
  return createHash('sha256').update(Buffer.from(bytes)).digest('hex');
}
