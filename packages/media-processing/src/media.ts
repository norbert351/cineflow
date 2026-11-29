import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { RenderError } from '@cineflow/shared';
import { buildArgs, renderError, runFfmpegOrThrow } from '@cineflow/ffmpeg';

/**
 * Media preparation. Deterministic ffmpeg-based transforms: trim, scale,
 * crop, frame extraction, audio extraction, conversion, aspect ratio and
 * frame rate normalization. Results are cached by input hash + operation so
 * the same asset is never decoded twice.
 */

export interface MediaOp {
  input: string;
  output: string;
}

export interface ProcessingCache {
  /** Cache root directory. */
  root: string;
  get(key: string): string | undefined;
  put(key: string, path: string): void;
}

export class FsProcessingCache implements ProcessingCache {
  readonly root: string;
  private readonly index = new Map<string, string>();

  constructor(root: string) {
    this.root = root;
    mkdirSync(root, { recursive: true });
    try {
      const raw = readFileSync(join(root, 'index.json'), 'utf8');
      const parsed = JSON.parse(raw) as Record<string, string>;
      for (const [key, path] of Object.entries(parsed)) this.index.set(key, path);
    } catch {
      // fresh cache
    }
  }

  get(key: string): string | undefined {
    const path = this.index.get(key);
    if (!path) return undefined;
    try {
      statSync(path);
      return path;
    } catch {
      return undefined;
    }
  }

  put(key: string, path: string): void {
    this.index.set(key, path);
    writeFileSync(join(this.root, 'index.json'), JSON.stringify(Object.fromEntries(this.index), null, 2));
  }
}

function fileHash(path: string): string {
  return createHash('sha256').update(readFileSync(path)).digest('hex').slice(0, 16);
}

/** Compute a stable cache key for an operation on a file. */
export function cacheKey(op: string, input: string, params: object): string {
  const entries = Object.entries(params as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .map(([k, v]) => [k, String(v)] as const)
    .sort(([a], [b]) => (a < b ? -1 : 1));
  return `${op}:${fileHash(input)}:${entries.map(([k, v]) => `${k}=${v}`).join(',')}`;
}

export interface TrimOptions {
  sourceInMs: number;
  durationMs: number;
}

/** Trim a segment out of a media file. */
export async function trimMedia(input: string, outputDir: string, options: TrimOptions, cache?: ProcessingCache): Promise<MediaOp> {
  const key = cacheKey('trim', input, options);
  const cached = cache?.get(key);
  const output = cached ?? join(outputDir, `${key}.mp4`);
  if (!cached) {
    const args = buildArgs([
      ['-y', '-ss', String(options.sourceInMs / 1000), '-i', input, '-t', String(options.durationMs / 1000)],
      ['-c', 'copy', output],
    ]);
    await runFfmpegOrThrow(args, { stage: 'media-preparation', code: 'TRIM_FAILED', context: `trim ${input}` });
    cache?.put(key, output);
  }
  return { input, output };
}

export interface ScaleOptions {
  width: number;
  height: number;
}

/** Scale a video or image to a target resolution (letterbox-free, exact). */
export async function scaleMedia(input: string, outputDir: string, options: ScaleOptions, cache?: ProcessingCache): Promise<MediaOp> {
  const key = cacheKey('scale', input, options);
  const cached = cache?.get(key);
  const output = cached ?? join(outputDir, `${key}.mp4`);
  if (!cached) {
    const args = buildArgs([
      ['-y', '-i', input],
      ['-vf', `scale=${options.width}:${options.height}:force_original_aspect_ratio=decrease,pad=${options.width}:${options.height}:(ow-iw)/2:(oh-ih)/2`],
      ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-pix_fmt', 'yuv420p'],
      ['-an', output],
    ]);
    await runFfmpegOrThrow(args, { stage: 'media-preparation', code: 'SCALE_FAILED', context: `scale ${input}` });
    cache?.put(key, output);
  }
  return { input, output };
}

export interface CropOptions {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Crop a region from a media file. */
export async function cropMedia(input: string, outputDir: string, options: CropOptions, cache?: ProcessingCache): Promise<MediaOp> {
  const key = cacheKey('crop', input, options);
  const cached = cache?.get(key);
  const output = cached ?? join(outputDir, `${key}.mp4`);
  if (!cached) {
    const args = buildArgs([
      ['-y', '-i', input],
      ['-vf', `crop=${options.width}:${options.height}:${options.x}:${options.y}`],
      ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-pix_fmt', 'yuv420p'],
      ['-an', output],
    ]);
    await runFfmpegOrThrow(args, { stage: 'media-preparation', code: 'CROP_FAILED', context: `crop ${input}` });
    cache?.put(key, output);
  }
  return { input, output };
}

export interface ExtractFrameOptions {
  atMs: number;
}

/** Extract a single frame as PNG at a given timestamp. */
export async function extractFrame(input: string, outputDir: string, options: ExtractFrameOptions, cache?: ProcessingCache): Promise<MediaOp> {
  const key = cacheKey('frame', input, options);
  const cached = cache?.get(key);
  const output = cached ?? join(outputDir, `${key}.png`);
  if (!cached) {
    const args = buildArgs([
      ['-y', '-ss', String(options.atMs / 1000), '-i', input],
      ['-frames:v', '1', output],
    ]);
    await runFfmpegOrThrow(args, { stage: 'media-preparation', code: 'FRAME_EXTRACT_FAILED', context: `extract frame ${input}` });
    cache?.put(key, output);
  }
  return { input, output };
}

export interface ExtractAudioOptions {
  sampleRate?: number;
  channels?: number;
}

/** Extract and normalize the audio track of a media file. */
export async function extractAudio(input: string, outputDir: string, options: ExtractAudioOptions = {}, cache?: ProcessingCache): Promise<MediaOp> {
  const key = cacheKey('audio', input, options);
  const cached = cache?.get(key);
  const output = cached ?? join(outputDir, `${key}.wav`);
  if (!cached) {
    const filters: string[] = [];
    if (options.sampleRate) filters.push(`aresample=${options.sampleRate}`);
    if (options.channels) filters.push(`pan=stereo|c0=c0|c1=c0`);
    const args = buildArgs([
      ['-y', '-i', input],
      ...(filters.length ? [['-af', filters.join(',')]] : []),
      ['-ac', String(options.channels ?? 2), '-ar', String(options.sampleRate ?? 48000), '-c:a', 'pcm_s16le', output],
    ]);
    await runFfmpegOrThrow(args, { stage: 'media-preparation', code: 'AUDIO_EXTRACT_FAILED', context: `extract audio ${input}` });
    cache?.put(key, output);
  }
  return { input, output };
}

export interface ConvertOptions {
  format: 'mp4' | 'webm' | 'mov';
  videoCodec: 'h264' | 'h265' | 'vp9';
  audioCodec: 'aac' | 'opus';
  fps: number;
  width: number;
  height: number;
  crf: number;
  preset: string;
}

const CODEC_MAP: Record<ConvertOptions['videoCodec'], string> = { h264: 'libx264', h265: 'libx265', vp9: 'libvpx-vp9' };
const AUDIO_CODEC_MAP: Record<ConvertOptions['audioCodec'], string> = { aac: 'aac', opus: 'libopus' };
const FORMAT_MAP: Record<ConvertOptions['format'], string> = { mp4: 'mp4', webm: 'webm', mov: 'mov' };

/** Convert a prepared segment to the final container/codec/fps/resolution. */
export async function convertMedia(input: string, outputDir: string, options: ConvertOptions, cache?: ProcessingCache): Promise<MediaOp> {
  const key = cacheKey('convert', input, options);
  const cached = cache?.get(key);
  const output = cached ?? join(outputDir, `${key}.${FORMAT_MAP[options.format]}`);
  if (!cached) {
    const args = buildArgs([
      ['-y', '-i', input],
      ['-vf', `scale=${options.width}:${options.height}:force_original_aspect_ratio=decrease,pad=${options.width}:${options.height}:(ow-iw)/2:(oh-ih)/2,fps=${options.fps}`],
      ['-c:v', CODEC_MAP[options.videoCodec], '-preset', options.preset, '-crf', String(options.crf), '-pix_fmt', 'yuv420p'],
      ['-c:a', AUDIO_CODEC_MAP[options.audioCodec]],
      ['-movflags', '+faststart', output],
    ]);
    await runFfmpegOrThrow(args, { stage: 'encode', code: 'CONVERT_FAILED', context: `convert ${input}` });
    cache?.put(key, output);
  }
  return { input, output };
}

/** Normalize a video to a target frame rate. */
export async function normalizeFps(input: string, outputDir: string, fps: number, cache?: ProcessingCache): Promise<MediaOp> {
  const key = cacheKey('fps', input, { fps });
  const cached = cache?.get(key);
  const output = cached ?? join(outputDir, `${key}.mp4`);
  if (!cached) {
    const args = buildArgs([
      ['-y', '-i', input],
      ['-vf', `fps=${fps}`],
      ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-pix_fmt', 'yuv420p'],
      ['-an', output],
    ]);
    await runFfmpegOrThrow(args, { stage: 'media-preparation', code: 'FPS_NORMALIZE_FAILED', context: `normalize fps ${input}` });
    cache?.put(key, output);
  }
  return { input, output };
}

export function toRenderError(error: unknown, stage: RenderError['stage'], context: string): RenderError {
  if (error && typeof error === 'object' && 'code' in error && 'stage' in error) {
    return error as RenderError;
  }
  return renderError('MEDIA_PREP_FAILED', stage, `${context}: ${error instanceof Error ? error.message : String(error)}`, {
    retryable: false,
  });
}
