import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { channelConfigSchema, editPlanSchema, renderManifestSchema, timelinePlanSchema } from '@cineflow/shared';
import { executeRender } from './pipeline.js';
import { RenderJob } from './job.js';

/**
 * The complete deterministic render test: approved EditPlan → RenderPlan →
 * fixture assets → FFmpeg renderer → video artifact → validation. The final
 * artifact is a real playable MP4 produced during CI with no external APIs.
 */

let work: string;
let assetA: string;
let assetB: string;
let voAudio: string;
let musicAudio: string;

function makeVideo(path: string, color: string): void {
  execFileSync('ffmpeg', [
    '-f', 'lavfi', '-i', `color=c=${color}:s=320x180:d=2:r=24`,
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-y', path,
  ], { stdio: 'ignore' });
}

function makeAudio(path: string, freq: string): void {
  execFileSync('ffmpeg', [
    '-f', 'lavfi', '-i', `sine=frequency=${freq}:duration=2`,
    '-c:a', 'pcm_s16le', '-ar', '48000', '-ac', '2', '-y', path,
  ], { stdio: 'ignore' });
}

beforeAll(() => {
  work = join(tmpdir(), `cineflow-e2e-${Date.now()}`);
  mkdirSync(work, { recursive: true });
  assetA = join(work, 'a.mp4');
  assetB = join(work, 'b.mp4');
  voAudio = join(work, 'vo.wav');
  musicAudio = join(work, 'music.wav');
  makeVideo(assetA, '0x2233cc');
  makeVideo(assetB, '0xcc3322');
  makeAudio(voAudio, '440');
  makeAudio(musicAudio, '220');
});

afterAll(() => {
  try {
    execFileSync('rm', ['-rf', work]);
  } catch {
    // best effort
  }
});

const channel = channelConfigSchema.parse({
  schemaVersion: '1.0.0',
  name: 'E2E Channel',
  niche: 'science',
  brand: { name: 'E2E', colors: ['#ff00ff'], fonts: { heading: 'Inter', body: 'Inter' }, watermark: { enabled: false } },
  voice: { provider: 'google-tts', voice: 'en-US-Wavenet-D' },
  tone: { style: 'documentary', pacing: 'measured', language: 'en' },
  pacing: { retentionEventEverySec: 15, maxStaticVisualSec: 6 },
  visual: { kenBurns: { enabled: true, intensity: 0.002 }, diversity: { minUniqueAssets: 2, maxUsesPerAsset: 1 } },
  music: { provider: 'pixabay-music', defaultMood: 'ambient', duckingDb: 6 },
  captions: { enabled: true, style: 'bottom-center', maxCharsPerLine: 42 },
  thumbnail: { palette: 'channel', textStyle: 'bold headline' },
  qualityGate: { passThreshold: 8, maxRevisions: 3 },
  platform: { targets: ['youtube'] },
});

const timelinePlan = timelinePlanSchema.parse({
  schemaVersion: '1.0.0',
  planId: 'timeline-e2e',
  scriptId: 'script-1',
  sourceRefs: { scenePlan: '1.0.0', visualPlan: '1.0.0' },
  metadata: { fps: 24, timecodeMode: 'non-drop-frame', vfrAware: false, timebase: 'milliseconds', resolution: { width: 320, height: 180 }, aspectRatio: '16:9', durationMs: 2000 },
  tracks: [
    { id: 'video-1', kind: 'video', name: 'Video 1', index: 0 },
    { id: 'voiceover-1', kind: 'voiceover', name: 'Voiceover 1', index: 2 },
  ],
  layers: [{ id: 'video-base', name: 'Base', kind: 'video', trackId: 'video-1', startMs: 0, endMs: 2000, priority: 0 }],
  regions: [
    { id: 'region-sc1', kind: 'scene', startMs: 0, endMs: 1000, sceneId: 'sc1', assetRefs: ['a1'], label: 'sc1' },
    { id: 'region-sc2', kind: 'scene', startMs: 1000, endMs: 2000, sceneId: 'sc2', assetRefs: ['a2'], label: 'sc2' },
  ],
  cuePoints: [],
  transitions: [{ id: 'tr-1', fromSceneId: 'sc1', toSceneId: 'sc2', type: 'cross-dissolve', durationMs: 200, boundaryMs: 1000, overlapMs: 200 }],
  effects: [],
  captions: { enabled: true, style: 'bottom-center', maxCharsPerLine: 42, entries: [{ id: 'cap-1', sentenceId: 's1', sceneId: 'sc1', groupId: 'g1', startMs: 0, endMs: 2000, text: 'Deep water hides strange lights', lines: ['Deep water hides strange lights'] }] },
  graphics: { entries: [{ id: 'g1', kind: 'lower-third', sceneId: 'sc1', startMs: 200, endMs: 1800, cueRef: 'cue-1', config: { text: 'Deep Currents', font: 'Inter', color: '#ffffff', position: 'bottom-left', animation: 'fade-in' } }] },
  synchronization: {
    narration: [{ sentenceId: 's1', chapterId: 'chapter-1', sceneId: 'sc1', text: 'Deep water hides strange lights.', startMs: 0, endMs: 2000, wpm: 60 }],
    music: [{ id: 'm1', kind: 'music', startMs: 0, endMs: 2000, label: 'bed' }],
    sfx: [],
    silence: [],
  },
  validation: { passed: true, issues: [] },
  confidence: { overall: 0.95, scores: { synchronization: 0.95, continuity: 0.95, timelineEfficiency: 0.95, captionTiming: 0.95, graphicTiming: 0.95, visualRhythm: 0.9, audioRhythm: 0.9, scenePacing: 0.9, completeness: 0.95 }, revision: 0 },
});

const editPlan = editPlanSchema.parse({
  schemaVersion: '1.0.0',
  editPlanId: 'edit-e2e-v1',
  timelineId: 'timeline-e2e',
  scriptId: 'script-1',
  editVersion: 1,
  sourceRefs: { scenePlan: '1.0.0', visualPlan: '1.0.0', timelinePlan: '1.0.0' },
  decisions: [
    { decisionId: 'dec-1', type: 'transition', regionId: 'region-sc2', reason: 'dissolve at chapter boundary', source: 'transition-director', priority: 0.8, confidence: 0.9, expectedEffect: 'smooth change', dependencies: [], params: { transition: 'cross-dissolve', durationMs: 200 } },
  ],
  rhythmMap: { metrics: { averageShotDurationMs: 1000, shotDurationVarianceMs: 0, cutFrequencyPerMin: 30, sceneCount: 2, sceneDensityPerMin: 60, narrationDensityWpm: 60, informationDensity: 0.3, visualChangeFrequencyPerMin: 30, emotionalIntensity: 0.5 }, issues: [] },
  transitionMap: { entries: [{ transitionId: 't1', regionId: 'region-sc2', fromSceneId: 'sc1', toSceneId: 'sc2', type: 'cross-dissolve', durationMs: 200, reason: 'boundary', confidence: 0.9, patternVariant: 0 }] },
  motionMap: { entries: [] },
  attentionMap: { risks: [], predictedRetention: 0.9 },
  audioInteractionMap: { entries: [] },
  revisionHistory: { entries: [] },
  beats: [],
  boredomMetrics: { visualVariety: 0.9, assetNovelty: 0.9, shotVariety: 0.9, shotDurationVariance: 0.5, motionVariety: 0.9, audioVariety: 0.9, transitionVariety: 0.9, chapterProgression: 0.9, openingStrength: 0.9, repetitionRate: 0.1 },
  openingAlignment: { checked: true, passed: true, detail: 'fixture opening aligns', issues: [] },
  qualityScore: 0.9,
  confidence: 0.9,
  approvalStatus: 'approved',
  review: { schemaVersion: '1.0.0', editVersion: 1, scores: { narrationAlignment: 1, pacing: 1, rhythm: 1, visualDiversity: 1, continuity: 1, emotionalAlignment: 1, transitionQuality: 1, motionQuality: 1, attentionRisk: 1, effectDiscipline: 1, audioInteraction: 1, blueprintCompliance: 1, timelineIntegrity: 1 }, overall: 0.92, issues: [], passed: true, revision: 0 },
});

function assets(): Record<string, string> {
  return { a1: assetA, a2: assetB };
}

function audioAssets(): Record<string, string> {
  return { 'vo:sc1': voAudio, 'music:m1': musicAudio };
}

describe('deterministic render pipeline', () => {
  it('renders a real video artifact that passes validation', async () => {
    const job = new RenderJob();
    const outDir = join(work, 'out1');
    mkdirSync(outDir, { recursive: true });
    const outputPath = join(outDir, 'final.mp4');
    const manifest = await executeRender({
      editPlan,
      timelinePlan,
      channel,
      assets: assets(),
      audioAssets: audioAssets(),
      config: { aspectRatio: '16:9', fps: 24, format: 'mp4', videoCodec: 'h264', audioCodec: 'aac', crf: 23, preset: 'veryfast', renderVersion: '11.0.0', providerVersion: '6.1.1' },
      provider: 'ffmpeg',
      workDir: join(outDir, 'work'),
      outputPath,
      job,
    });

    expect(job.state).toBe('completed');
    expect(statSync(outputPath).size).toBeGreaterThan(1000);
    expect(renderManifestSchema.safeParse(manifest).success).toBe(true);
    expect(manifest.validation.passed).toBe(true);
    expect(manifest.provider.id).toBe('ffmpeg');
    expect(manifest.artifact.resolution).toEqual({ width: 1920, height: 1080 });
    expect(manifest.artifact.fps).toBe(24);
    expect(manifest.artifact.hasAudio).toBe(true);
    expect(manifest.reproducibility.editPlanHash).toMatch(/^[0-9a-f]{64}$/);
    expect(manifest.reproducibility.renderPlanHash).toMatch(/^[0-9a-f]{64}$/);
  }, 180000);

  it('is reproducible: identical inputs produce identical hashes', async () => {
    const outDir = join(work, 'out2');
    mkdirSync(outDir, { recursive: true });
    const manifest1 = await executeRender({
      editPlan, timelinePlan, channel,
      assets: assets(), audioAssets: audioAssets(),
      config: { aspectRatio: '16:9', fps: 24, format: 'mp4', videoCodec: 'h264', audioCodec: 'aac', crf: 23, preset: 'veryfast', renderVersion: '11.0.0', providerVersion: '6.1.1' },
      provider: 'ffmpeg',
      workDir: join(outDir, 'work1'), outputPath: join(outDir, 'a.mp4'),
    });
    const manifest2 = await executeRender({
      editPlan, timelinePlan, channel,
      assets: assets(), audioAssets: audioAssets(),
      config: { aspectRatio: '16:9', fps: 24, format: 'mp4', videoCodec: 'h264', audioCodec: 'aac', crf: 23, preset: 'veryfast', renderVersion: '11.0.0', providerVersion: '6.1.1' },
      provider: 'ffmpeg',
      workDir: join(outDir, 'work2'), outputPath: join(outDir, 'b.mp4'),
    });
    expect(manifest1.reproducibility.editPlanHash).toBe(manifest2.reproducibility.editPlanHash);
    expect(manifest1.reproducibility.renderPlanHash).toBe(manifest2.reproducibility.renderPlanHash);
    expect(manifest1.validation.passed).toBe(true);
    expect(manifest2.validation.passed).toBe(true);
  }, 180000);

  it('fails safely when an asset is missing (no silent substitution)', async () => {
    const job = new RenderJob();
    const outDir = join(work, 'out3');
    mkdirSync(outDir, { recursive: true });
    await expect(
      executeRender({
        editPlan, timelinePlan, channel,
        assets: { a1: assetA },
        audioAssets: audioAssets(),
        config: { aspectRatio: '16:9', fps: 24, format: 'mp4', videoCodec: 'h264', audioCodec: 'aac', crf: 23, preset: 'veryfast', renderVersion: '11.0.0', providerVersion: '6.1.1' },
        provider: 'ffmpeg',
        workDir: join(outDir, 'work'), outputPath: join(outDir, 'final.mp4'),
        job,
      }),
    ).rejects.toMatchObject({ code: 'ASSET_MISSING', recoverable: false, retryable: false });
    expect(job.state).toBe('failed');
    expect(job.error?.code).toBe('ASSET_MISSING');
  }, 60000);

  it('records progress through the deterministic stages', async () => {
    const states: string[] = [];
    const job = new RenderJob({ onProgress: (p) => states.push(p.state) });
    const outDir = join(work, 'out4');
    mkdirSync(outDir, { recursive: true });
    await executeRender({
      editPlan, timelinePlan, channel,
      assets: assets(), audioAssets: audioAssets(),
      config: { aspectRatio: '16:9', fps: 24, format: 'mp4', videoCodec: 'h264', audioCodec: 'aac', crf: 23, preset: 'veryfast', renderVersion: '11.0.0', providerVersion: '6.1.1' },
      provider: 'ffmpeg',
      workDir: join(outDir, 'work'), outputPath: join(outDir, 'final.mp4'),
      job,
    });
    expect(states[0]).toBe('preparing');
    expect(states).toContain('rendering');
    expect(states[states.length - 1]).toBe('completed');
    expect(existsSync(join(outDir, 'final.mp4'))).toBe(true);
  }, 180000);
});
