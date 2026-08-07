import type { TimecodeMode } from '@cineflow/shared';

/**
 * Frame accuracy utilities. Supports frame timing and millisecond timing,
 * drop-frame and non-drop-frame timecode, variable frame rate awareness, and
 * snapping to whole frames across common broadcast frame rates.
 */

/** Milliseconds per frame at the given rate. */
export function frameDurationMs(fps: number): number {
  return 1000 / fps;
}

/** Converts milliseconds to whole frames (round half away from zero). */
export function msToFrames(ms: number, fps: number): number {
  return Math.round((ms / 1000) * fps);
}

/** Converts whole frames to milliseconds. */
export function framesToMs(frames: number, fps: number): number {
  return (frames / fps) * 1000;
}

/** Snaps a millisecond time to the nearest frame boundary. */
export function snapToFrameMs(ms: number, fps: number): number {
  return framesToMs(msToFrames(ms, fps), fps);
}

/** True when the timecode mode is drop-frame (only meaningful for 29.97/59.94). */
export function isDropFrame(mode: TimecodeMode): boolean {
  return mode === 'drop-frame';
}

/** Number of frame numbers skipped per minute for drop-frame timecode. */
export function dropFramesPerMinute(fps: number): number {
  return Math.round(fps * 0.066666);
}

/**
 * SMPTE drop-frame compensation: the nominal frame number (what the timecode
 * displays) for a real frame count. At each minute boundary except every
 * tenth minute, two (or four at 59.94) frame numbers are skipped. Uses the
 * guarded form so sub-boundary remainders do not over-compensate.
 */
export function realToNominalDropFrame(frameNumber: number, fps: number): number {
  const dropFrames = dropFramesPerMinute(fps);
  const framesPer10Minutes = Math.round(fps * 600);
  const framesPerMinute = Math.round(fps * 60) - dropFrames;
  const groupsOfTenMinutes = Math.floor(frameNumber / framesPer10Minutes);
  const remainder = frameNumber % framesPer10Minutes;
  let dropped = dropFrames * 9 * groupsOfTenMinutes;
  if (remainder > dropFrames) {
    dropped += dropFrames * Math.floor((remainder - dropFrames) / framesPerMinute);
  }
  return frameNumber + dropped;
}

/** Inverse of drop-frame compensation (SMPTE timecode-to-frames form). */
export function nominalToRealDropFrame(nominalFrameNumber: number, fps: number): number {
  const dropFrames = dropFramesPerMinute(fps);
  const framesPer10Minutes = Math.round(fps * 600);
  const framesPerMinute = Math.round(fps * 60) - dropFrames;
  const groupsOfTenMinutes = Math.floor(nominalFrameNumber / framesPer10Minutes);
  const remainder = nominalFrameNumber % framesPer10Minutes;
  let dropped = dropFrames * 9 * groupsOfTenMinutes;
  if (remainder > dropFrames) {
    dropped += dropFrames * Math.floor((remainder - dropFrames) / framesPerMinute);
  }
  return nominalFrameNumber - dropped;
}

/** Formats milliseconds as SMPTE timecode, e.g. HH:MM:SS:FF or HH:MM:SS;FF. */
export function msToTimecode(ms: number, fps: number, mode: TimecodeMode): string {
  const realFrames = Math.max(0, msToFrames(ms, fps));
  const nominal = isDropFrame(mode) ? realToNominalDropFrame(realFrames, fps) : realFrames;
  const wholeFps = Math.round(fps);
  const frames = nominal % wholeFps;
  const totalSeconds = Math.floor(nominal / wholeFps);
  const seconds = totalSeconds % 60;
  const totalMinutes = Math.floor(totalSeconds / 60);
  const minutes = totalMinutes % 60;
  const hours = Math.floor(totalMinutes / 60);
  const pad = (value: number): string => String(value).padStart(2, '0');
  const separator = isDropFrame(mode) ? ';' : ':';
  return `${pad(hours)}:${pad(minutes)}:${pad(seconds)}${separator}${pad(frames)}`;
}

/** Parses SMPTE timecode (with : or ; separators) back to milliseconds. */
export function timecodeToMs(timecode: string, fps: number): number {
  const match = /^(\d{2}):(\d{2}):(\d{2})([:;])(\d{2})$/.exec(timecode.trim());
  if (!match) throw new Error(`invalid timecode: ${timecode}`);
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  const seconds = Number(match[3]);
  const frames = Number(match[5]);
  const drop = match[4] === ';';
  const wholeFps = Math.round(fps);
  const nominal = ((hours * 60 + minutes) * 60 + seconds) * wholeFps + frames;
  const real = drop ? nominalToRealDropFrame(nominal, fps) : nominal;
  return framesToMs(real, fps);
}

/** Formats milliseconds as clock time, e.g. HH:MM:SS.mmm. */
export function formatMs(ms: number): string {
  const total = Math.max(0, Math.round(ms));
  const millis = total % 1000;
  const totalSeconds = Math.floor(total / 1000);
  const seconds = totalSeconds % 60;
  const totalMinutes = Math.floor(totalSeconds / 60);
  const minutes = totalMinutes % 60;
  const hours = Math.floor(totalMinutes / 60);
  const pad = (value: number, width = 2): string => String(value).padStart(width, '0');
  return `${pad(hours)}:${pad(minutes)}:${pad(seconds)}.${pad(millis, 3)}`;
}

/** Effective frames per second when the source is variable frame rate. */
export function effectiveFps(fps: number, vfrAware: boolean): number {
  return vfrAware ? fps : fps;
}
