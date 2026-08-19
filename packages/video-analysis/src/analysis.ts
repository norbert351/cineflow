import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { buildArgs, probeMedia, validateArg } from '@cineflow/ffmpeg';

/**
 * Deterministic, local, credential-free analysis of a rendered video file.
 * Every measurement uses ffprobe/ffmpeg spawned with a validated argv array
 * (no shell). Cost control rule: prefer these measurements over any AI
 * analysis, because they are exact, cheap and repeatable.
 */

export interface TimeSegment {
  startMs: number;
  endMs: number;
  durationMs: number;
}

export interface VideoStreamInfo {
  codec: string;
  width: number;
  height: number;
  fps: number;
  pixFmt?: string;
}

export interface AudioStreamInfo {
  codec: string;
  channels: number;
  sampleRate: number;
}

export interface VideoProbe {
  container: string;
  durationMs: number;
  sizeBytes: number;
  bitrateBps: number;
  videoStream?: VideoStreamInfo;
  audioStream?: AudioStreamInfo;
}

export interface FrameSample {
  index: number;
  timeMs: number;
  hash: string;
}

export interface RepeatedRange {
  hash: string;
  timeMs: number;
  durationMs: number;
  occurrences: number;
}

export interface AudioLevels {
  meanVolumeDb: number | null;
  maxVolumeDb: number | null;
  rmsDb: number | null;
  peakDb: number | null;
  /** True when the true peak exceeds full scale (samples were clamped). */
  clipping: boolean;
  channels: number;
}

export interface RegionStats {
  meanLuma: number;
  maxLuma: number;
}

export interface ColorSignature {
  r: number;
  g: number;
  b: number;
  luma: number;
}

export interface DecodeErrorReport {
  errorCount: number;
  sampleErrors: string[];
}

function ms(seconds: number): number {
  return Math.round(seconds * 1000);
}

function parseFps(value: string): number {
  const parts = value.split('/');
  if (parts.length === 2 && Number(parts[1]) !== 0) {
    return Number(parts[0]) / Number(parts[1]);
  }
  return Number(value) || 0;
}

/** Probe the file with ffprobe and normalize the shape. */
export async function probeVideo(path: string): Promise<VideoProbe> {
  validateArg(path, 'path');
  const raw = await probeMedia(path);
  const format = (raw.format ?? {}) as { format_name?: string; duration?: string; size?: string; bit_rate?: string };
  const streams = (raw.streams ?? []) as Array<Record<string, unknown>>;
  const video = streams.find((s) => s.codec_type === 'video');
  const audio = streams.find((s) => s.codec_type === 'audio');
  return {
    container: format.format_name ?? 'unknown',
    durationMs: ms(Number(format.duration ?? 0)),
    sizeBytes: Number(format.size ?? 0),
    bitrateBps: Number(format.bit_rate ?? 0),
    videoStream: video
      ? {
          codec: String(video.codec_name ?? 'unknown'),
          width: Number(video.width ?? 0),
          height: Number(video.height ?? 0),
          fps: parseFps(String((video as { avg_frame_rate?: string }).avg_frame_rate ?? '0')),
          pixFmt: video.pix_fmt !== undefined ? String(video.pix_fmt) : undefined,
        }
      : undefined,
    audioStream: audio
      ? {
          codec: String(audio.codec_name ?? 'unknown'),
          channels: Number(audio.channels ?? 0),
          sampleRate: Number(audio.sample_rate ?? 0),
        }
      : undefined,
  };
}

interface ParseOptions {
  minDurationMs?: number;
}

function filterSegments(segments: TimeSegment[], options: ParseOptions = {}): TimeSegment[] {
  const min = options.minDurationMs ?? 0;
  return segments.filter((segment) => segment.durationMs >= min);
}

/** Black frame detection via the blackdetect filter. */
export async function detectBlackSegments(path: string, options: { pixThreshold?: number; minDurationMs?: number } = {}): Promise<TimeSegment[]> {
  const pix = options.pixThreshold ?? 0.1;
  const args = buildArgs([
    ['-i', path],
    ['-vf', `blackdetect=d=0.1:pix_th=${pix}`],
    ['-an', '-f', 'null', '-'],
  ]);
  const result = await new Promise<{ code: number; stderr: string }>((resolve, reject) => {
    const child = spawn('ffmpeg', args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '';
    child.stderr?.on('data', (chunk: Buffer) => {
      stderr += chunk.toString();
    });
    child.on('error', reject);
    child.on('close', (code) => resolve({ code: code ?? -1, stderr }));
  });
  const segments: TimeSegment[] = [];
  for (const line of result.stderr.split('\n')) {
    const m = line.match(/black_start:\s*([\d.]+) black_end:\s*([\d.]+) black_duration:\s*([\d.]+)/);
    if (m) {
      const start = Number(m[1]);
      const end = Number(m[2]);
      segments.push({ startMs: ms(start), endMs: ms(end), durationMs: ms(end - start) });
    }
  }
  return filterSegments(segments, options);
}

/** Frozen frame detection via the freezedetect filter. */
export async function detectFrozenSegments(path: string, options: { noiseDb?: number; minDurationMs?: number; durationMs?: number } = {}): Promise<TimeSegment[]> {
  const noise = options.noiseDb ?? -60;
  const args = buildArgs([
    ['-i', path],
    ['-vf', `freezedetect=n=${noise}dB:d=0.4`],
    ['-an', '-f', 'null', '-'],
  ]);
  const result = await new Promise<{ code: number; stderr: string }>((resolve, reject) => {
    const child = spawn('ffmpeg', args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '';
    child.stderr?.on('data', (chunk: Buffer) => {
      stderr += chunk.toString();
    });
    child.on('error', reject);
    child.on('close', (code) => resolve({ code: code ?? -1, stderr }));
  });
  const segments: TimeSegment[] = [];
  let startMs: number | null = null;
  for (const line of result.stderr.split('\n')) {
    const start = line.match(/freeze_start:\s*([\d.]+)/);
    const end = line.match(/freeze_end:\s*([\d.]+)/);
    const duration = line.match(/freeze_duration:\s*([\d.]+)/);
    if (start) startMs = ms(Number(start[1]));
    if (end && startMs !== null) {
      const endMsValue = ms(Number(end[1]));
      const durationMsValue = duration ? ms(Number(duration[1])) : Math.max(0, endMsValue - startMs);
      segments.push({ startMs, endMs: endMsValue, durationMs: durationMsValue });
      startMs = null;
    }
  }
  // A freeze that never ends (fully static clip) closes at EOF.
  if (startMs !== null) {
    const endMsValue = options.durationMs ?? startMs + 1;
    segments.push({ startMs, endMs: endMsValue, durationMs: Math.max(0, endMsValue - startMs) });
  }
  return filterSegments(segments, options);
}

/** Scene change timestamps via scdet. Returns seconds. */
export interface SceneChangeStats {
  /** Scene count from the approved timeline plan (source of truth). */
  plannedScenes: number;
  /** Planned boundaries visible in the render as confirmed visual changes. */
  editorialBoundaries: number;
  /** Raw FFmpeg scdet events NOT explained by a planned boundary. */
  technicalFrameChanges: number;
  /** Planned boundaries that could NOT be confirmed in the render. */
  missingBoundaries: number;
  /** Planned boundary times (seconds) that were confirmed by a detected change. */
  confirmedBoundarySec: number[];
  /** Chapter/story-beat boundaries visible in the render as confirmed changes. */
  storyBeatChanges: number;
  /** Planned story-beat boundaries that could NOT be confirmed in the render. */
  missingStoryBeatBoundaries: number;
}

/**
 * Classify raw FFmpeg scdet events against the PLANNED editorial boundaries.
 * The planned timeline is the source of truth for the editorial scene count;
 * scdet events that do not coincide with a planned boundary are technical
 * frame changes (fades, camera motion, compression noise, brightness shifts)
 * and must never be counted as editorial scenes. Story-beat (chapter)
 * boundaries are measured separately from ordinary scene boundaries so a
 * chapter change that lands on screen is never conflated with a routine cut.
 */
export async function detectEditorialSceneChanges(
  path: string,
  plannedBoundariesSec: number[],
  options: { threshold?: number; boundaryToleranceSec?: number; storyBeatBoundariesSec?: number[] } = {},
): Promise<SceneChangeStats> {
  const tolerance = options.boundaryToleranceSec ?? 0.45;
  const raw = await detectSceneChanges(path, options.threshold);
  const confirmedBoundarySec: number[] = [];
  for (const boundary of plannedBoundariesSec) {
    if (raw.some((event) => Math.abs(event - boundary) <= tolerance)) {
      confirmedBoundarySec.push(boundary);
    }
  }
  const technicalFrameChanges = raw.filter((event) => !plannedBoundariesSec.some((boundary) => Math.abs(event - boundary) <= tolerance));

  // Story-beat (chapter) boundaries confirmed independently of scene cuts.
  const storyBeatBoundaries = options.storyBeatBoundariesSec ?? [];
  let storyBeatChanges = 0;
  for (const boundary of storyBeatBoundaries) {
    if (raw.some((event) => Math.abs(event - boundary) <= tolerance)) storyBeatChanges += 1;
  }

  return {
    plannedScenes: plannedBoundariesSec.length + 1,
    editorialBoundaries: confirmedBoundarySec.length,
    technicalFrameChanges: technicalFrameChanges.length,
    missingBoundaries: plannedBoundariesSec.length - confirmedBoundarySec.length,
    confirmedBoundarySec,
    storyBeatChanges,
    missingStoryBeatBoundaries: storyBeatBoundaries.length - storyBeatChanges,
  };
}

export async function detectSceneChanges(path: string, threshold = 1.0): Promise<number[]> {
  const args = buildArgs([
    ['-i', path],
    ['-vf', `scdet=threshold=${threshold}`],
    ['-an', '-f', 'null', '-'],
  ]);
  const result = await new Promise<{ code: number; stderr: string }>((resolve, reject) => {
    const child = spawn('ffmpeg', args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '';
    child.stderr?.on('data', (chunk: Buffer) => {
      stderr += chunk.toString();
    });
    child.on('error', reject);
    child.on('close', (code) => resolve({ code: code ?? -1, stderr }));
  });
  const changes: number[] = [];
  for (const line of result.stderr.split('\n')) {
    const m = line.match(/lavfi\.scd\.time:\s*([\d.]+)/);
    if (m) changes.push(Number(m[1]));
  }
  return changes;
}

/** Sample one grayscale frame per second (scaled down), sha256 each. */
export async function sampleFrameHashes(path: string, rate = 1): Promise<FrameSample[]> {
  const width = 160;
  const height = 90;
  const frameBytes = width * height; // gray, 1 byte per pixel
  const args = buildArgs([
    ['-i', path],
    ['-vf', `fps=${rate},scale=${width}:${height},format=gray`],
    ['-f', 'rawvideo', '-pix_fmt', 'gray', '-'],
  ]);
  const samples: FrameSample[] = [];
  let index = 0;
  let buffer = Buffer.alloc(0);
  await new Promise<void>((resolve, reject) => {
    const child = spawn('ffmpeg', args, { stdio: ['ignore', 'pipe', 'ignore'] });
    child.stdout?.on('data', (chunk: Buffer) => {
      buffer = Buffer.concat([buffer, chunk]);
      while (buffer.length >= frameBytes) {
        const frame = buffer.subarray(0, frameBytes);
        buffer = buffer.subarray(frameBytes);
        const hash = createHash('sha256').update(frame).digest('hex');
        samples.push({ index, timeMs: Math.round((index / rate) * 1000), hash });
        index += 1;
      }
    });
    child.on('error', reject);
    child.on('close', () => resolve());
  });
  return samples;
}

/**
 * Group identical frame hashes into repeated ranges. Consecutive identical
 * frames form one range (static/frozen). Identical hashes that reappear at
 * a different time are repeated footage.
 */
export function groupRepeatedFrames(samples: FrameSample[]): RepeatedRange[] {
  const ranges: RepeatedRange[] = [];
  let i = 0;
  while (i < samples.length) {
    const sample = samples[i];
    if (!sample) break;
    const hash = sample.hash;
    let j = i + 1;
    while (j < samples.length && samples[j]?.hash === hash) j += 1;
    const run = samples.slice(i, j);
    const occurrences = samples.filter((s) => s.hash === hash).length;
    const first = run[0];
    const last = run[run.length - 1];
    if (!first) {
      i = j;
      continue;
    }
    ranges.push({
      hash,
      timeMs: first.timeMs,
      durationMs: Math.max(0, (last ? last.timeMs : first.timeMs) - first.timeMs + 1000),
      occurrences,
    });
    i = j;
  }
  return ranges;
}

/** Silence segments via silencedetect. */
export async function detectSilenceSegments(path: string, options: { thresholdDb?: number; minDurationMs?: number } = {}): Promise<TimeSegment[]> {
  const noise = options.thresholdDb ?? -35;
  const args = buildArgs([
    ['-i', path],
    ['-af', `silencedetect=noise=${noise}dB:d=0.2`],
    ['-f', 'null', '-'],
  ]);
  const result = await new Promise<{ code: number; stderr: string }>((resolve, reject) => {
    const child = spawn('ffmpeg', args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '';
    child.stderr?.on('data', (chunk: Buffer) => {
      stderr += chunk.toString();
    });
    child.on('error', reject);
    child.on('close', (code) => resolve({ code: code ?? -1, stderr }));
  });
  const segments: TimeSegment[] = [];
  let startMs: number | null = null;
  for (const line of result.stderr.split('\n')) {
    const start = line.match(/silence_start:\s*([\d.]+)/);
    const end = line.match(/silence_end:\s*([\d.]+)/);
    const duration = line.match(/silence_duration:\s*([\d.]+)/);
    if (start) startMs = ms(Number(start[1]));
    if (end && startMs !== null) {
      const endMsValue = ms(Number(end[1]));
      const durationMsValue = duration ? ms(Number(duration[1])) : Math.max(0, endMsValue - startMs);
      segments.push({ startMs, endMs: endMsValue, durationMs: durationMsValue });
      startMs = null;
    }
  }
  return filterSegments(segments, options);
}

interface FfmpegFilterRun {
  code: number;
  stderr: string;
}

async function runFilter(path: string, filter: string): Promise<FfmpegFilterRun> {
  const args = buildArgs([['-i', path], ['-af', filter], ['-f', 'null', '-']]);
  return new Promise((resolve, reject) => {
    const child = spawn('ffmpeg', args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '';
    child.stderr?.on('data', (chunk: Buffer) => {
      stderr += chunk.toString();
    });
    child.on('error', reject);
    child.on('close', (code) => resolve({ code: code ?? -1, stderr }));
  });
}

/** Volume and clipping levels from volumedetect + astats. */
export async function audioLevels(path: string): Promise<AudioLevels> {
  const volume = await runFilter(path, 'volumedetect');
  const stats = await runFilter(path, 'astats=metadata=0:reset=0');
  const mean = volume.stderr.match(/mean_volume: ([\d.-]+) dB/);
  const max = volume.stderr.match(/max_volume: ([\d.-]+) dB/);
  const rms = stats.stderr.match(/RMS level dB: ([\d.-]+)/);
  const peak = stats.stderr.match(/Peak level dB: ([\d.-]+)/);
  const channels = (stats.stderr.match(/Channel: (\d+)/g) ?? []).length;
  const peakDbValue = peak ? Number(peak[1]) : null;
  return {
    meanVolumeDb: mean ? Number(mean[1]) : null,
    maxVolumeDb: max ? Number(max[1]) : null,
    rmsDb: rms ? Number(rms[1]) : null,
    peakDb: peakDbValue,
    // True peak above full scale only happens when samples were clamped.
    clipping: peakDbValue !== null && peakDbValue > 0.5,
    channels,
  };
}

/**
 * Extract a single frame at a timestamp and compute luminance stats over a
 * crop region. Region is normalized 0..1 within the frame. Used to detect
 * burned-in caption activity (bottom band) and scene content changes.
 */
export async function sampleRegionStats(path: string, atMs: number, region: { x: number; y: number; w: number; h: number }): Promise<RegionStats> {
  const seconds = atMs / 1000;
  const crop = `crop=iw*${region.w}:ih*${region.h}:iw*${region.x}:ih*${region.y}`;
  const args = buildArgs([
    ['-ss', String(seconds)],
    ['-i', path],
    ['-frames:v', '1'],
    ['-vf', `${crop},scale=32:32,format=gray`],
    ['-f', 'rawvideo', '-pix_fmt', 'gray', '-'],
  ]);
  const pixels = await new Promise<Buffer>((resolve, reject) => {
    const chunks: Buffer[] = [];
    const child = spawn('ffmpeg', args, { stdio: ['ignore', 'pipe', 'ignore'] });
    child.stdout?.on('data', (chunk: Buffer) => chunks.push(chunk));
    child.on('error', reject);
    child.on('close', () => resolve(Buffer.concat(chunks)));
  });
  const values = Array.from(pixels);
  if (values.length === 0) return { meanLuma: 0, maxLuma: 0 };
  const meanLuma = values.reduce((sum, v) => sum + v, 0) / values.length;
  return { meanLuma, maxLuma: Math.max(...values) };
}

/** Average color of a representative frame, for scene content signatures. */
export async function assetColorSignature(path: string): Promise<ColorSignature> {
  const args = buildArgs([
    ['-i', path],
    ['-frames:v', '1'],
    ['-vf', 'scale=16:16,format=rgb24'],
    ['-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'],
  ]);
  const pixels = await new Promise<Buffer>((resolve, reject) => {
    const chunks: Buffer[] = [];
    const child = spawn('ffmpeg', args, { stdio: ['ignore', 'pipe', 'ignore'] });
    child.stdout?.on('data', (chunk: Buffer) => chunks.push(chunk));
    child.on('error', reject);
    child.on('close', () => resolve(Buffer.concat(chunks)));
  });
  if (pixels.length < 3) return { r: 0, g: 0, b: 0, luma: 0 };
  let r = 0;
  let g = 0;
  let b = 0;
  let count = 0;
  for (let i = 0; i + 2 < pixels.length; i += 3) {
    r += pixels[i] ?? 0;
    g += pixels[i + 1] ?? 0;
    b += pixels[i + 2] ?? 0;
    count += 1;
  }
  r = Math.round(r / count);
  g = Math.round(g / count);
  b = Math.round(b / count);
  return { r, g, b, luma: Math.round(0.299 * r + 0.587 * g + 0.114 * b) };
}

/** Count decode errors reported by ffmpeg at -v error level. */
export async function detectDecodeErrors(path: string): Promise<DecodeErrorReport> {
  const args = buildArgs([['-v', 'error'], ['-i', path], ['-f', 'null', '-']]);
  const result = await new Promise<{ code: number; stderr: string }>((resolve, reject) => {
    const child = spawn('ffmpeg', args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '';
    child.stderr?.on('data', (chunk: Buffer) => {
      stderr += chunk.toString();
    });
    child.on('error', reject);
    child.on('close', (code) => resolve({ code: code ?? -1, stderr }));
  });
  const lines = result.stderr
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => /error|Invalid|corrupt|failed/i.test(line));
  return { errorCount: lines.length, sampleErrors: lines.slice(0, 5) };
}

/** Euclidian color distance between two signatures, 0..441. */
export function colorDistance(a: ColorSignature, b: ColorSignature): number {
  return Math.sqrt((a.r - b.r) ** 2 + (a.g - b.g) ** 2 + (a.b - b.b) ** 2);
}
