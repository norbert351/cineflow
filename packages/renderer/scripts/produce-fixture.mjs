#!/usr/bin/env node
/**
 * Produces the committed Phase 11 fixture video: runs the full deterministic
 * pipeline (EditPlan → RenderPlan → FFmpeg → validation) with locally
 * generated fixture assets and writes the artifact + manifest into
 * packages/renderer/fixtures/. This is the success-criterion artifact.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dirname } from 'node:path';
const shared = await import('@cineflow/shared');
const renderer = await import('@cineflow/renderer');
const { executeRender, RenderJob } = renderer;

const __dirname = dirname(fileURLToPath(import.meta.url));
const fixturesDir = join(__dirname, '..', 'fixtures');
mkdirSync(fixturesDir, { recursive: true });
const work = join(tmpdir(), 'cineflow-fixture-producer');
mkdirSync(work, { recursive: true });

const assetA = join(work, 'a.mp4');
const assetB = join(work, 'b.mp4');
const vo = join(work, 'vo.wav');
const music = join(work, 'music.wav');

execFileSync('ffmpeg', ['-f', 'lavfi', '-i', 'color=c=0x2233cc:s=320x180:d=2:r=24', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-y', assetA], { stdio: 'ignore' });
execFileSync('ffmpeg', ['-f', 'lavfi', '-i', 'color=c=0xcc3322:s=320x180:d=2:r=24', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-y', assetB], { stdio: 'ignore' });
execFileSync('ffmpeg', ['-f', 'lavfi', '-i', 'sine=frequency=440:duration=2', '-c:a', 'pcm_s16le', '-ar', '48000', '-ac', '2', '-y', vo], { stdio: 'ignore' });
execFileSync('ffmpeg', ['-f', 'lavfi', '-i', 'sine=frequency=220:duration=2', '-c:a', 'pcm_s16le', '-ar', '48000', '-ac', '2', '-y', music], { stdio: 'ignore' });

const { channelConfigSchema, editPlanSchema, timelinePlanSchema } = shared;

const channel = channelConfigSchema.parse({
  schemaVersion: '1.0.0', name: 'Fixture Channel', niche: 'science',
  brand: { name: 'Fixture', colors: ['#ff00ff'], fonts: { heading: 'Inter', body: 'Inter' }, watermark: { enabled: false } },
  voice: { provider: 'google-tts', voice: 'en-US-Wavenet-D' }, tone: { style: 'documentary', pacing: 'measured', language: 'en' },
  pacing: { retentionEventEverySec: 15, maxStaticVisualSec: 6 },
  visual: { kenBurns: { enabled: true, intensity: 0.002 }, diversity: { minUniqueAssets: 2, maxUsesPerAsset: 1 } },
  music: { provider: 'pixabay-music', defaultMood: 'ambient', duckingDb: 6 },
  captions: { enabled: true, style: 'bottom-center', maxCharsPerLine: 42 },
  thumbnail: { palette: 'channel', textStyle: 'bold headline' },
  qualityGate: { passThreshold: 8, maxRevisions: 3 },
  platform: { targets: ['youtube'] },
});

const timeline = timelinePlanSchema.parse({
  schemaVersion: '1.0.0', planId: 'timeline-fixture', scriptId: 'script-1',
  sourceRefs: { scenePlan: '1.0.0', visualPlan: '1.0.0' },
  metadata: { fps: 24, timecodeMode: 'non-drop-frame', vfrAware: false, timebase: 'milliseconds', resolution: { width: 320, height: 180 }, aspectRatio: '16:9', durationMs: 2000 },
  tracks: [{ id: 'video-1', kind: 'video', name: 'Video 1', index: 0 }, { id: 'voiceover-1', kind: 'voiceover', name: 'Voiceover 1', index: 2 }],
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
    sfx: [], silence: [],
  },
  validation: { passed: true, issues: [] },
  confidence: { overall: 0.95, scores: { synchronization: 0.95, continuity: 0.95, timelineEfficiency: 0.95, captionTiming: 0.95, graphicTiming: 0.95, visualRhythm: 0.9, audioRhythm: 0.9, scenePacing: 0.9, completeness: 0.95 }, revision: 0 },
});

const edit = editPlanSchema.parse({
  schemaVersion: '1.0.0', editPlanId: 'edit-fixture-v1', timelineId: 'timeline-fixture', scriptId: 'script-1', editVersion: 1,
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

const job = new RenderJob({ onProgress: (p) => process.stdout.write(`\r${p.label.padEnd(60)}`) });
const outputPath = join(fixturesDir, 'fixture-render.mp4');

const manifest = await executeRender({
  editPlan: edit, timelinePlan: timeline, channel,
  assets: { a1: assetA, a2: assetB },
  audioAssets: { 'vo:sc1': vo, 'music:m1': music },
  config: { aspectRatio: '16:9', fps: 24, format: 'mp4', videoCodec: 'h264', audioCodec: 'aac', crf: 23, preset: 'veryfast', renderVersion: '11.0.0', providerVersion: '6.1.1' },
  provider: 'ffmpeg', workDir: join(work, 'work'), outputPath, job,
});

writeFileSync(join(fixturesDir, 'fixture-manifest.json'), JSON.stringify(manifest, null, 2));
console.log('\nFIXTURE OK:', manifest.validation.passed, outputPath, manifest.artifact.sizeBytes, 'bytes');
console.log('editPlanHash:', manifest.reproducibility.editPlanHash);
console.log('renderPlanHash:', manifest.reproducibility.renderPlanHash);
