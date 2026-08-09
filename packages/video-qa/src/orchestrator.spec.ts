import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { channelConfigSchema, editPlanSchema, renderPlanSchema, timelinePlanSchema } from '@cineflow/shared';
import { canContinueRevision, runVideoQa } from './orchestrator.js';

/**
 * Phase 12 integration test: approved EditPlan -> RenderPlan -> real FFmpeg
 * render -> Video QA on the ACTUAL artifact -> Film Critic -> report. The QA
 * never trusts the metadata, it measures the rendered pixels.
 */

let work: string;
let assetA: string;
let assetB: string;
let vo: string;
let music: string;

function channel() {
  return channelConfigSchema.parse({
    schemaVersion: '1.0.0', name: 'QA Fixture', niche: 'science',
    brand: { name: 'QA', colors: ['#ff00ff'], fonts: { heading: 'Inter', body: 'Inter' }, watermark: { enabled: false } },
    voice: { provider: 'google-tts', voice: 'en-US-Wavenet-D' }, tone: { style: 'documentary', pacing: 'measured', language: 'en' },
    pacing: { retentionEventEverySec: 15, maxStaticVisualSec: 6 },
    visual: { kenBurns: { enabled: true, intensity: 0.002 }, diversity: { minUniqueAssets: 2, maxUsesPerAsset: 1 } },
    music: { provider: 'pixabay-music', defaultMood: 'ambient', duckingDb: 6 },
    captions: { enabled: true, style: 'bottom-center', maxCharsPerLine: 42 },
    thumbnail: { palette: 'channel', textStyle: 'bold headline' },
    qualityGate: { passThreshold: 8, maxRevisions: 3 },
    platform: { targets: ['youtube'] },
  });
}

function timeline() {
  return timelinePlanSchema.parse({
    schemaVersion: '1.0.0', planId: 'timeline-qa', scriptId: 'script-1',
    sourceRefs: { scenePlan: '1.0.0', visualPlan: '1.0.0' },
    metadata: { fps: 24, timecodeMode: 'non-drop-frame', vfrAware: false, timebase: 'milliseconds', resolution: { width: 160, height: 90 }, aspectRatio: '16:9', durationMs: 6000 },
    tracks: [{ id: 'video-1', kind: 'video', name: 'Video 1', index: 0 }, { id: 'voiceover-1', kind: 'voiceover', name: 'Voiceover 1', index: 2 }],
    layers: [{ id: 'video-base', name: 'Base', kind: 'video', trackId: 'video-1', startMs: 0, endMs: 6000, priority: 0 }],
    regions: [
      { id: 'region-sc1', kind: 'scene', startMs: 0, endMs: 3000, sceneId: 'sc1', assetRefs: ['a1'], label: 'sc1' },
      { id: 'region-sc2', kind: 'scene', startMs: 3000, endMs: 6000, sceneId: 'sc2', assetRefs: ['a2'], label: 'sc2' },
    ],
    cuePoints: [],
    transitions: [{ id: 'tr-1', fromSceneId: 'sc1', toSceneId: 'sc2', type: 'cross-dissolve', durationMs: 200, boundaryMs: 3000, overlapMs: 200 }],
    effects: [],
    captions: {
      enabled: true, style: 'bottom-center', maxCharsPerLine: 42,
      entries: [
        { id: 'cap-1', sentenceId: 's1', sceneId: 'sc1', groupId: 'g1', startMs: 0, endMs: 3000, text: 'Deep water hides strange lights', lines: ['Deep water hides strange lights'] },
        { id: 'cap-2', sentenceId: 's2', sceneId: 'sc2', groupId: 'g2', startMs: 3000, endMs: 6000, text: 'The current carries them past', lines: ['The current carries them past'] },
      ],
    },
    graphics: { entries: [] },
    synchronization: {
      narration: [
        { sentenceId: 's1', chapterId: 'chapter-1', sceneId: 'sc1', text: 'Deep water hides strange lights.', startMs: 0, endMs: 3000, wpm: 60 },
        { sentenceId: 's2', chapterId: 'chapter-2', sceneId: 'sc2', text: 'The current carries them past.', startMs: 3000, endMs: 6000, wpm: 60 },
      ],
      music: [{ id: 'm1', kind: 'music', startMs: 0, endMs: 6000, label: 'bed' }],
      sfx: [], silence: [],
    },
    validation: { passed: true, issues: [] },
    confidence: { overall: 0.95, scores: { synchronization: 0.95, continuity: 0.95, timelineEfficiency: 0.95, captionTiming: 0.95, graphicTiming: 0.95, visualRhythm: 0.9, audioRhythm: 0.9, scenePacing: 0.9, completeness: 0.95 }, revision: 0 },
  });
}

function editPlan() {
  return editPlanSchema.parse({
    schemaVersion: '1.0.0', editPlanId: 'edit-qa-v1', timelineId: 'timeline-qa', scriptId: 'script-1', editVersion: 1,
    sourceRefs: { scenePlan: '1.0.0', visualPlan: '1.0.0', timelinePlan: '1.0.0' },
    decisions: [{ decisionId: 'dec-1', type: 'transition', regionId: 'region-sc2', reason: 'dissolve at chapter boundary', source: 'transition-director', priority: 0.8, confidence: 0.9, expectedEffect: 'smooth change', dependencies: [], params: { transition: 'cross-dissolve', durationMs: 200 } }],
    rhythmMap: { metrics: { averageShotDurationMs: 1000, shotDurationVarianceMs: 0, cutFrequencyPerMin: 30, sceneCount: 2, sceneDensityPerMin: 60, narrationDensityWpm: 60, informationDensity: 0.3, visualChangeFrequencyPerMin: 30, emotionalIntensity: 0.5 }, issues: [] },
    transitionMap: { entries: [{ transitionId: 't1', regionId: 'region-sc2', fromSceneId: 'sc1', toSceneId: 'sc2', type: 'cross-dissolve', durationMs: 200, reason: 'boundary', confidence: 0.9, patternVariant: 0 }] },
    motionMap: { entries: [] },
    attentionMap: { risks: [], predictedRetention: 0.9 },
    audioInteractionMap: { entries: [] },
    revisionHistory: { entries: [] },
    qualityScore: 0.9, confidence: 0.9, approvalStatus: 'approved',
    review: { schemaVersion: '1.0.0', editVersion: 1, scores: { narrationAlignment: 1, pacing: 1, rhythm: 1, visualDiversity: 1, continuity: 1, emotionalAlignment: 1, transitionQuality: 1, motionQuality: 1, attentionRisk: 1, effectDiscipline: 1, audioInteraction: 1, blueprintCompliance: 1, timelineIntegrity: 1 }, overall: 0.92, issues: [], passed: true, revision: 0 },
  });
}

function renderPlan() {
  return renderPlanSchema.parse({
    schemaVersion: '1.0.0', renderPlanId: 'rp-qa', editPlanId: 'edit-qa-v1', timelineId: 'timeline-qa',
    project: { title: 'QA Fixture', durationMs: 6000, resolution: { width: 1920, height: 1080 }, fps: 24, aspectRatio: '16:9', timecodeMode: 'non-drop-frame' },
    output: { format: 'mp4', videoCodec: 'h264', audioCodec: 'aac', quality: { crf: 23, preset: 'veryfast' } },
    videoTracks: [
      { id: 'sc1', kind: 'video', assetRef: 'a1', sourcePath: assetA, startMs: 0, endMs: 3000, sourceInMs: 0, sourceOutMs: 3000 },
      { id: 'sc2', kind: 'video', assetRef: 'a2', sourcePath: assetB, startMs: 3000, endMs: 6000, sourceInMs: 0, sourceOutMs: 3000 },
    ],
    transitions: [{ id: 't1', atMs: 3000, type: 'cross-dissolve', durationMs: 200, fromTrackId: 'sc1', toTrackId: 'sc2' }],
    audioTracks: [{ id: 'at-1', kind: 'voiceover', assetRef: 'vo', startMs: 0, endMs: 6000, volume: 1, fadeInMs: 0, fadeOutMs: 0 }],
    captions: {
      enabled: true,
      style: { position: 'bottom-center', fontFamily: 'Inter', fontSize: 12, fontWeight: 700, color: '#ffffff', highlightColor: '#ff00ff', backgroundOpacity: 0.5, safeZone: 'tv' },
      entries: [
        { startMs: 0, endMs: 3000, text: 'Deep water hides strange lights', highlightWordIndex: 0 },
        { startMs: 3000, endMs: 6000, text: 'The current carries them past', highlightWordIndex: 0 },
      ],
    },
    graphics: [],
    fonts: [],
    hashes: { editPlanHash: 'a'.repeat(64), configHash: 'b'.repeat(64) },
    versions: { renderVersion: '12.0.0', provider: 'ffmpeg', providerVersion: '6.1.1' },
  });
}

async function renderFixture(): Promise<string> {
  const { executeRender, RenderJob } = await import('@cineflow/renderer');
  const outputPath = join(work, 'qa-render.mp4');
  const job = new RenderJob({});
  await executeRender({
    editPlan: editPlan(), timelinePlan: timeline(), channel: channel(),
    assets: { a1: assetA, a2: assetB },
    audioAssets: { 'vo:sc1': vo, 'vo:sc2': vo, 'music:m1': music },
    config: { aspectRatio: '16:9', fps: 24, format: 'mp4', videoCodec: 'h264', audioCodec: 'aac', crf: 23, preset: 'veryfast', renderVersion: '12.0.0', providerVersion: '6.1.1' },
    provider: 'ffmpeg', workDir: join(work, 'render-work'), outputPath, job,
  });
  return outputPath;
}

beforeAll(() => {
  work = join(tmpdir(), `vqa-spec-${Date.now()}`);
  mkdirSync(work, { recursive: true });
  assetA = join(work, 'a.mp4');
  assetB = join(work, 'b.mp4');
  vo = join(work, 'vo.wav');
  music = join(work, 'music.wav');
  // Moving test patterns (not solid colors): a static fixture would correctly
  // fail the visual gates as a bad video.
  execFileSync('ffmpeg', ['-f', 'lavfi', '-i', 'testsrc2=s=320x180:d=3:r=24', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-y', assetA], { stdio: 'ignore' });
  execFileSync('ffmpeg', ['-f', 'lavfi', '-i', 'testsrc2=s=320x180:d=3:r=24', '-vf', 'hue=h=90', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-y', assetB], { stdio: 'ignore' });
  execFileSync('ffmpeg', ['-f', 'lavfi', '-i', 'sine=frequency=220:duration=6', '-c:a', 'pcm_s16le', '-ar', '48000', '-ac', '2', '-y', vo], { stdio: 'ignore' });
  execFileSync('ffmpeg', ['-f', 'lavfi', '-i', 'sine=frequency=110:duration=6', '-c:a', 'pcm_s16le', '-ar', '48000', '-ac', '2', '-y', music], { stdio: 'ignore' });
});

afterAll(() => {
  try {
    execFileSync('rm', ['-rf', work]);
  } catch {
    // best effort
  }
});

describe('video-qa integration', () => {
  it('renders a real video and produces a validated quality report from it', async () => {
    const videoPath = await renderFixture();
    const { report, critique, technicalChecks } = await runVideoQa({
      videoPath,
      renderPlan: renderPlan(),
      timelinePlan: timeline(),
      channel: channel(),
      editPlan: editPlan(),
    });
    expect(technicalChecks.every((check) => check.passed)).toBe(true);
    expect(report.observability.framesAnalyzed).toBeGreaterThan(0);
    expect(report.observability.analysisDurationMs).toBeGreaterThan(0);
    expect(report.observability.providers).toContain('ffmpeg');
    expect(critique.overallAssessment.length).toBeGreaterThan(10);
    expect(report.decision).toBe('PASS');
    expect(report.approval).toBe('AUTO_APPROVED');
    expect(report.scores.overall).toBeGreaterThanOrEqual(6);
    expect(report.scores.technical).toBeGreaterThanOrEqual(8);
  }, 300000);

  it('rejects a corrupt artifact with a critical technical issue', async () => {
    const corrupt = join(work, 'corrupt.mp4');
    writeFileSync(corrupt, Buffer.from([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]));
    const { report } = await runVideoQa({
      videoPath: corrupt,
      renderPlan: renderPlan(),
      timelinePlan: timeline(),
      channel: channel(),
    });
    expect(report.decision).toBe('REJECTED');
    expect(report.issues.some((issue) => issue.severity === 'critical' && issue.category === 'technical')).toBe(true);
  }, 120000);

  it('detects a missing audio stream on a render without audio', async () => {
    const noAudioPath = join(work, 'noaudio.mp4');
    execFileSync('ffmpeg', ['-f', 'lavfi', '-i', 'color=c=0x2244cc:s=160x90:d=2:r=24', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-an', '-y', noAudioPath], { stdio: 'ignore' });
    const plan = renderPlan();
    const { report } = await runVideoQa({
      videoPath: noAudioPath,
      renderPlan: { ...plan, audioTracks: [{ id: 'at-1', kind: 'voiceover', assetRef: 'vo', startMs: 0, endMs: 2000, volume: 1, fadeInMs: 0, fadeOutMs: 0 }] },
      timelinePlan: timeline(),
      channel: channel(),
    });
    expect(report.decision).toBe('REJECTED');
    expect(report.issues.some((issue) => issue.category === 'audio' && issue.severity === 'critical')).toBe(true);
  }, 120000);

  it('bounded revision loop prevents infinite iterations', () => {
    expect(canContinueRevision(0)).toBe(true);
    expect(canContinueRevision(2)).toBe(true);
    expect(canContinueRevision(3)).toBe(false);
    expect(canContinueRevision(3, { maxRevisions: 5 })).toBe(true);
  });
});
