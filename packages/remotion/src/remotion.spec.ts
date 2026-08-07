import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { renderPlanSchema } from '@cineflow/shared';
import { generateEntry, renderWithRemotion } from './remotion.js';

/**
 * The Remotion provider renders a real composition from a RenderPlan using
 * @remotion/bundler + @remotion/renderer (Remotion's own compositor, no
 * Chrome or network required). The fixture is deliberately tiny to keep CI
 * fast on the 3.6GB VM.
 */

let work: string;
let clip: string;

beforeAll(() => {
  work = join(tmpdir(), `cineflow-remotion-${Date.now()}`);
  mkdirSync(work, { recursive: true });
  clip = join(work, 'clip.mp4');
  execFileSync('ffmpeg', ['-f', 'lavfi', '-i', 'testsrc=duration=1:size=160x90:rate=24', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-y', clip], { stdio: 'ignore' });
});

afterAll(() => {
  try {
    execFileSync('rm', ['-rf', work]);
  } catch {
    // best effort
  }
});

function buildPlan() {
  return renderPlanSchema.parse({
  schemaVersion: '1.0.0',
  renderPlanId: 'rp-remotion',
  editPlanId: 'ep-1',
  timelineId: 'tl-1',
  project: { title: 'Remotion Fixture', durationMs: 1000, resolution: { width: 160, height: 90 }, fps: 24, aspectRatio: '16:9', timecodeMode: 'non-drop-frame' },
  output: { format: 'mp4', videoCodec: 'h264', audioCodec: 'aac', quality: { crf: 23, preset: 'veryfast' } },
  videoTracks: [
    { id: 'vt-1', kind: 'video', assetRef: 'a1', sourcePath: clip, startMs: 0, endMs: 1000, sourceInMs: 0, sourceOutMs: 1000 },
    { id: 'vt-2', kind: 'video', assetRef: 'a1', sourcePath: clip, startMs: 500, endMs: 1000, sourceInMs: 0, sourceOutMs: 500, transform: { scale: 1.2, opacity: 0.9, x: 0, y: 0, rotation: 0, blendMode: 'normal' }, motion: [{ kind: 'zoom', startMs: 500, endMs: 1000, from: { scale: 1 }, to: { scale: 1.2 }, easing: 'ease-in-out' }] },
  ],
  transitions: [{ id: 't1', atMs: 500, type: 'cross-dissolve', durationMs: 200, fromTrackId: 'vt-1', toTrackId: 'vt-2' }],
  audioTracks: [],
  captions: { enabled: true, style: { position: 'bottom-center', fontFamily: 'Inter', fontSize: 12, fontWeight: 700, color: '#ffffff', highlightColor: '#ff00ff', backgroundOpacity: 0.5, safeZone: 'tv' }, entries: [{ startMs: 200, endMs: 900, text: 'Remotion renders this', highlightWordIndex: 0 }] },
  graphics: [{ id: 'g1', kind: 'lower-third', startMs: 0, endMs: 1000, text: 'CINEFLOW', config: { position: 'bottom-left', fontFamily: 'Inter', fontSize: 14, fontWeight: 600, color: '#ff00ff', animation: 'fade-in' } }],
  fonts: [{ family: 'Inter', weights: [400, 700], license: 'open', fallback: 'sans-serif' }],
  hashes: { editPlanHash: 'a'.repeat(64), configHash: 'b'.repeat(64) },
    versions: { renderVersion: '11.0.0', provider: 'remotion', providerVersion: '4.0.507' },
  });
}

describe('remotion provider', () => {
  it('generates a deterministic composition entry from the plan', () => {
    const entry = generateEntry(buildPlan());
    expect(entry).toContain('export const compositionId');
    expect(entry).toContain(`width = 160`);
    expect(entry).toContain('durationInFrames = 24');
    expect(entry).toContain('Remotion renders this');
    expect(entry).not.toContain('rm -rf');
  });

  it('renders a real video with the remotion compositor', async () => {
    const result = await renderWithRemotion(buildPlan(), { entryDir: join(work, 'entry') });
    expect(existsSync(result.outputPath)).toBe(true);
    expect(statSync(result.outputPath).size).toBeGreaterThan(500);
    expect(result.fps).toBe(24);
    expect(result.frames).toBe(24);
    // Real artifact proof: ffprobe the output for container, streams, resolution, codec, duration.
    const probe = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type,codec_name,width,height:format=duration,format_name', '-of', 'json', result.outputPath], { encoding: 'utf8' });
    const info = JSON.parse(probe);
    const video = info.streams.find((s: { codec_type: string }) => s.codec_type === 'video');
    const audio = info.streams.find((s: { codec_type: string }) => s.codec_type === 'audio');
    expect(video).toBeDefined();
    expect(video.codec_name).toBe('h264');
    expect(video.width).toBe(160);
    expect(video.height).toBe(90);
    expect(Number(info.format.duration)).toBeGreaterThan(0.9);
    expect(info.format.format_name).toContain('mp4');
    // Remotion muxes a silent AAC track by default even with no audio elements.
    // When present it must be aac, never a missing or foreign codec.
    if (audio) expect(audio.codec_name).toBe('aac');
  }, 300000);
});
