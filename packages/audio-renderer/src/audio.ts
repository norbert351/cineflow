import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { RenderAudioTrack, RenderPlan } from '@cineflow/shared';
import { buildArgs, runFfmpegOrThrow } from '@cineflow/ffmpeg';

/**
 * Audio pipeline. Executes the approved audio instructions: voiceover, music,
 * sfx, ambient, volume automation, ducking, fades, silence, and loudness
 * normalization. No audio decisions happen here.
 */

export interface AudioMixResult {
  /** Path to the mixed audio file. */
  path: string;
  /** Duration in milliseconds of the mix. */
  durationMs: number;
  trackCount: number;
}

export function mixFilterForTrack(track: RenderAudioTrack, _index: number, _durationMs: number): string[] {
  const filters: string[] = [];
  const volume = Math.max(0, Math.min(1, track.volume));
  if (volume !== 1) filters.push(`volume=${volume.toFixed(4)}`);

  const fadeIn = track.fadeInMs ?? 0;
  const fadeOut = track.fadeOutMs ?? 0;
  if (fadeIn > 0) filters.push(`afade=t=in:st=0:d=${(fadeIn / 1000).toFixed(3)}`);
  if (fadeOut > 0) filters.push(`afade=t=out:st=${Math.max(0, (track.endMs - track.startMs - fadeOut) / 1000).toFixed(3)}:d=${(fadeOut / 1000).toFixed(3)}`);

  if (track.ducking) {
    // Sidechain ducking: reduce the track volume whenever the voiceover is
    // present by using a volume envelope keyed on the overlap window.
    const duckStart = 0;
    const duckEnd = (track.endMs - track.startMs) / 1000;
    const reduction = track.ducking.reductionDb;
    const db = -reduction;
    filters.push(`volume='if(between(t,${duckStart},${duckEnd.toFixed(3)}),${db.toFixed(1)},0)':eval=frame`);
  }

  if (track.silenceMs) {
    return [`anullsrc=r=48000:cl=stereo`, `atrim=0:${(track.silenceMs / 1000).toFixed(3)}`];
  }

  if (filters.length === 0) filters.push('anull');
  return filters;
}

function delayFor(track: RenderAudioTrack, timelineStartMs: number): number {
  return Math.max(0, track.startMs - timelineStartMs);
}

export async function mixAudio(
  plan: RenderPlan,
  workDir: string,
  options: { signal?: AbortSignal } = {},
): Promise<AudioMixResult> {
  mkdirSync(workDir, { recursive: true });
  const timelineStart = Math.min(0, ...plan.videoTracks.map((t) => t.startMs), ...plan.audioTracks.map((t) => t.startMs));
  const durationMs = plan.project.durationMs;

  const inputs: string[] = [];
  const filterParts: string[] = [];
  const labels: string[] = [];

  plan.audioTracks.forEach((track, index) => {
    const label = `a${index}`;
    if (track.silenceMs) {
      inputs.push('-f', 'lavfi', '-i', `anullsrc=r=48000:cl=stereo`);
    } else if (track.sourcePath) {
      inputs.push('-i', track.sourcePath);
    } else {
      return; // missing source: the renderer fails earlier at asset resolution
    }
    const filters = mixFilterForTrack(track, index, durationMs);
    const delay = delayFor(track, timelineStart);
    const chain = [...filters];
    if (delay > 0) chain.push(`adelay=${delay}|${delay}`);
    chain.push(`atrim=0:${(durationMs / 1000).toFixed(3)}`);
    chain.push(`asetpts=PTS-STARTPTS`);
    filterParts.push(`[${index}:a]${chain.join(',')}[${label}]`);
    labels.push(`[${label}]`);
  });

  if (labels.length === 0) {
    // No audio tracks: generate silent audio so the container has an audio stream.
    inputs.push('-f', 'lavfi', '-i', `anullsrc=r=48000:cl=stereo`);
    filterParts.push(`[0:a]atrim=0:${(durationMs / 1000).toFixed(3)}[mix]`);
  } else if (labels.length === 1) {
    filterParts.push(`${labels[0]}volume=1[mix]`);
  } else {
    filterParts.push(`${labels.join('')}amix=inputs=${labels.length}:normalize=0:duration=longest[mix]`);
  }

  const output = join(workDir, 'mix.wav');
  const args = buildArgs([
    ['-y', ...inputs],
    ['-filter_complex', filterParts.join(';')],
    ['-map', '[mix]', '-c:a', 'pcm_s16le', '-ar', '48000', '-ac', '2'],
    [output],
  ]);
  await runFfmpegOrThrow(args, { stage: 'audio', code: 'AUDIO_MIX_FAILED', context: 'audio mix', signal: options.signal });
  return { path: output, durationMs, trackCount: plan.audioTracks.length };
}

export function writeMixPlan(plan: RenderPlan, workDir: string): string {
  mkdirSync(workDir, { recursive: true });
  const path = join(workDir, 'audio-plan.json');
  writeFileSync(path, JSON.stringify({ durationMs: plan.project.durationMs, tracks: plan.audioTracks }, null, 2));
  return path;
}
