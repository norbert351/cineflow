import { execFileSync } from 'node:child_process';
import { statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { mixFilterForTrack, mixAudio } from './audio.js';

const BASE = {
  schemaVersion: '1.0.0',
  renderPlanId: 'rp-1',
  editPlanId: 'ep-1',
  timelineId: 'tl-1',
  project: { title: 't', durationMs: 2000, resolution: { width: 320, height: 180 }, fps: 24, aspectRatio: '16:9', timecodeMode: 'non-drop-frame' },
  output: { format: 'mp4' as const, videoCodec: 'h264' as const, audioCodec: 'aac' as const, quality: { crf: 20, preset: 'veryfast' } },
  videoTracks: [],
  transitions: [],
  audioTracks: [],
  captions: { enabled: false, entries: [] },
  graphics: { tracks: [] },
  fonts: [],
  hashes: { editPlanHash: 'h', configHash: 'h' },
  versions: { renderVersion: '11.0.0', provider: 'ffmpeg', providerVersion: '6.1.1' },
};

function track(overrides: Record<string, unknown> = {}) {
  return {
    id: 'a1',
    kind: 'music' as const,
    assetRef: 'music:1',
    startMs: 0,
    endMs: 2000,
    volume: 0.8,
    fadeInMs: 100,
    fadeOutMs: 100,
    ...overrides,
  };
}

describe('audio renderer', () => {
  it('adds volume and fades for a music track', () => {
    const filters = mixFilterForTrack(track(), 0, 2000);
    expect(filters.join(',')).toContain('volume=0.8000');
    expect(filters.join(',')).toContain('afade=t=in:st=0:d=0.100');
    expect(filters.join(',')).toContain('afade=t=out:st=1.900:d=0.100');
  });

  it('generates silence for silence tracks', () => {
    const filters = mixFilterForTrack(track({ kind: 'ambient', silenceMs: 500 }), 0, 2000);
    expect(filters[0]).toContain('anullsrc');
    expect(filters[1]).toContain('atrim=0:0.500');
  });

  it('applies ducking envelopes', () => {
    const filters = mixFilterForTrack(track({ ducking: { against: 'voiceover', reductionDb: 6 } }), 0, 2000);
    expect(filters.join(',')).toContain('between(t,0,2.000)');
    expect(filters.join(',')).toContain('-6.0');
  });

  it('mixes real audio to a wav file', async () => {
    const work = join(tmpdir(), `cineflow-audio-${Date.now()}`);
    const voPath = join(work, 'vo.wav');
    const musicPath = join(work, 'music.wav');
    execFileSync('mkdir', ['-p', work]);
    execFileSync('ffmpeg', ['-f', 'lavfi', '-i', 'sine=frequency=440:duration=2', '-y', voPath], { stdio: 'ignore' });
    execFileSync('ffmpeg', ['-f', 'lavfi', '-i', 'sine=frequency=220:duration=2', '-y', musicPath], { stdio: 'ignore' });
    const plan = {
      ...BASE,
      audioTracks: [
        { id: 'vo', kind: 'voiceover' as const, assetRef: 'vo:1', startMs: 0, endMs: 2000, volume: 1, sourcePath: voPath },
        { id: 'music', kind: 'music' as const, assetRef: 'music:1', startMs: 0, endMs: 2000, volume: 0.4, sourcePath: musicPath, ducking: { against: 'voiceover', reductionDb: 6 } },
      ],
    };
    const result = await mixAudio(plan as never, work);
    const stat = statSync(result.path) as { size: number };
    expect(stat.size).toBeGreaterThan(1000);
    expect(result.trackCount).toBe(2);
  }, 60000);
});
