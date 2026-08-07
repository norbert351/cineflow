import type {
  AspectRatio,
  Resolution,
  TimelineMetadata,
  TimecodeMode,
} from '@cineflow/shared';

/**
 * Timeline model helpers: metadata construction, aspect ratio inference, and
 * small plan-building utilities. The TimelinePlan contract itself lives in
 * @cineflow/shared; this package supplies the assembly logic.
 */

export interface MetadataOptions {
  fps: number;
  resolution: Resolution;
  timecodeMode?: TimecodeMode;
  vfrAware?: boolean;
  timebase?: 'frames' | 'milliseconds';
  durationMs: number;
}

/** Default 30 fps, 1920x1080, non-drop-frame, constant frame rate. */
export function buildTimelineMetadata(options: MetadataOptions): TimelineMetadata {
  return {
    fps: options.fps,
    timecodeMode: options.timecodeMode ?? defaultTimecodeMode(options.fps),
    vfrAware: options.vfrAware ?? false,
    timebase: options.timebase ?? 'milliseconds',
    resolution: options.resolution,
    aspectRatio: aspectRatioFor(options.resolution),
    durationMs: options.durationMs,
  };
}

/** Drop-frame is the industry default for fractional NTSC rates. */
export function defaultTimecodeMode(fps: number): TimecodeMode {
  return fps === 29.97 || fps === 59.94 || fps === 23.976 ? 'drop-frame' : 'non-drop-frame';
}

export function aspectRatioFor(resolution: Resolution): AspectRatio {
  const { width, height } = resolution;
  const candidates: Array<[AspectRatio, number, number]> = [
    ['16:9', 16, 9],
    ['9:16', 9, 16],
    ['1:1', 1, 1],
    ['4:3', 4, 3],
    ['3:4', 3, 4],
    ['21:9', 21, 9],
  ];
  for (const [ratio, w, h] of candidates) {
    if (Math.abs(width * h - height * w) <= Math.max(1, Math.round(width / 50))) {
      return ratio;
    }
  }
  return '16:9';
}

/** Stable plan id for a production. */
export function planIdFor(scriptId: string, revision = 0): string {
  return `timeline-${scriptId}${revision > 0 ? `-r${revision}` : ''}`;
}

/** Clamps a value into [0, 1]. */
export function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}
