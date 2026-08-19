import { describe, expect, it } from 'vitest';
import type { CandidateAsset, TimelinePlan, VisualPlan } from '@cineflow/shared';
import { channelConfigSchema } from '@cineflow/shared';
import { analyzeAttention } from './attention.js';

const CHANNEL = channelConfigSchema.parse({
  schemaVersion: '1.0.0',
  name: 'Test Channel',
  niche: 'science',
  brand: {
    name: 'Test Channel',
    colors: ['#ff00ff'],
    fonts: { heading: 'Inter', body: 'Inter' },
    watermark: { enabled: false, position: 'bottom-right' },
  },
  voice: { provider: 'google-tts', voice: 'en-US-Wavenet-D', speed: 1, pitch: 0 },
  tone: { style: 'documentary', pacing: 'measured', language: 'en' },
  pacing: { retentionEventEverySec: 15, maxStaticVisualSec: 6 },
  visual: { kenBurns: { enabled: true, intensity: 0.002 }, diversity: { minUniqueAssets: 3, maxUsesPerAsset: 2 } },
  music: { provider: 'pixabay-music', defaultMood: 'ambient', duckingDb: 6 },
  captions: { enabled: true, style: 'bottom-center', maxCharsPerLine: 42 },
  thumbnail: { palette: 'channel', textStyle: 'bold headline' },
  qualityGate: { passThreshold: 8, maxRevisions: 3 },
  platform: { targets: ['youtube'] },
});

function plan(overrides: Partial<TimelinePlan> = {}): TimelinePlan {
  const base: TimelinePlan = {
    schemaVersion: '1.0.0',
    planId: 'timeline-1',
    scriptId: 'script-1',
    sourceRefs: { scenePlan: '1.0.0', visualPlan: '1.0.0' },
    metadata: { fps: 30, timecodeMode: 'non-drop-frame', vfrAware: false, timebase: 'milliseconds', resolution: { width: 1920, height: 1080 }, aspectRatio: '16:9', durationMs: 32000 },
    tracks: [{ id: 'video-1', kind: 'video', name: 'Video 1', index: 0, visible: true, locked: false, muted: false }],
    layers: [],
    regions: [
      { id: 'region-sc1', kind: 'scene', startMs: 800, endMs: 10800, sceneId: 'sc1', assetRefs: ['pexels:a1'], label: '' },
      { id: 'region-sc2', kind: 'scene', startMs: 10800, endMs: 20800, sceneId: 'sc2', assetRefs: ['pexels:a2'], label: '' },
      { id: 'region-sc3', kind: 'scene', startMs: 20800, endMs: 30800, sceneId: 'sc3', assetRefs: ['pexels:a3'], label: '' },
    ],
    cuePoints: [],
    transitions: [],
    effects: [],
    captions: { enabled: true, style: 'bottom-center', maxCharsPerLine: 42, entries: [] },
    graphics: { entries: [] },
    synchronization: {
      narration: [
        { sentenceId: 'c1:s0', chapterId: 'chapter-1', sceneId: 'sc1', text: 'The deep ocean hides many secrets.', startMs: 800, endMs: 5000, wpm: 150 },
        { sentenceId: 'c2:s0', chapterId: 'chapter-2', sceneId: 'sc2', text: 'Trenches carve the seafloor.', startMs: 10800, endMs: 15000, wpm: 150 },
        { sentenceId: 'c2:s1', chapterId: 'chapter-2', sceneId: 'sc3', text: 'Pressure crushes everything.', startMs: 20800, endMs: 25000, wpm: 150 },
      ],
      music: [],
      sfx: [],
      silence: [],
      transitions: [],
    },
    validation: { passed: true, issues: [] },
    confidence: { overall: 0.9, scores: { synchronization: 0.9, continuity: 0.9, timelineEfficiency: 0.9, captionTiming: 0.9, graphicTiming: 0.9, visualRhythm: 0.9, audioRhythm: 0.9, scenePacing: 0.9, completeness: 0.9 }, revision: 0 },
  };
  return { ...base, ...overrides };
}

describe('analyzeAttention', () => {
  it('flags long static visuals beyond the channel budget', () => {
    const timeline = plan({
      regions: [
        { id: 'region-sc1', kind: 'scene', startMs: 800, endMs: 20800, sceneId: 'sc1', assetRefs: ['pexels:a1'], label: '' },
        { id: 'region-sc1-hold', kind: 'hold', startMs: 800, endMs: 20800, sceneId: 'sc1', assetRefs: ['pexels:a1'], label: 'static image hold' },
      ],
      metadata: { ...plan().metadata, durationMs: 20800 },
      synchronization: { ...plan().synchronization, narration: [] },
    });
    const map = analyzeAttention({ channel: CHANNEL, timelinePlan: timeline });
    expect(map.risks.some((risk) => risk.kind === 'long-static-visual')).toBe(true);
  });

  it('flags repeated footage and weak visual change', () => {
    const timeline = plan({
      regions: [
        { id: 'region-sc1', kind: 'scene', startMs: 800, endMs: 10800, sceneId: 'sc1', assetRefs: ['pexels:a1'], label: '' },
        { id: 'region-sc2', kind: 'scene', startMs: 10800, endMs: 20800, sceneId: 'sc2', assetRefs: ['pexels:a1'], label: '' },
      ],
      metadata: { ...plan().metadata, durationMs: 20800 },
    });
    const map = analyzeAttention({ channel: CHANNEL, timelinePlan: timeline });
    expect(map.risks.some((risk) => risk.kind === 'repeated-footage')).toBe(true);
    expect(map.risks.some((risk) => risk.kind === 'weak-visual-change')).toBe(true);
  });

  it('flags narration without visual support for long narration', () => {
    const timeline = plan({
      regions: [{ id: 'region-sc1', kind: 'scene', startMs: 800, endMs: 30800, sceneId: 'sc1', assetRefs: ['pexels:a1'], label: '' }],
      metadata: { ...plan().metadata, durationMs: 30800 },
      synchronization: {
        ...plan().synchronization,
        narration: [{ sentenceId: 'c1:s0', chapterId: 'chapter-1', sceneId: 'sc1', text: 'A very long narration beat that runs on and on without any visual reinforcement at all.', startMs: 800, endMs: 25800, wpm: 150 }],
      },
    });
    const map = analyzeAttention({ channel: CHANNEL, timelinePlan: timeline });
    expect(map.risks.some((risk) => risk.kind === 'narration-without-visual-support')).toBe(true);
  });

  it('detects premature reveals and delayed visual responses', () => {
    const timeline = plan({
      cuePoints: [
        { id: 'cue-1', kind: 'lower-third', sceneId: 'sc1', atMs: 400, durationMs: 4000, priority: 1, label: 'Early reveal' },
        { id: 'cue-2', kind: 'map', sceneId: 'sc2', atMs: 20000, durationMs: 5000, priority: 1, label: 'Late map' },
      ],
      graphics: {
        entries: [
          {
            id: 'g1',
            kind: 'lower-third',
            sceneId: 'sc1',
            startMs: 400,
            endMs: 4400,
            config: { text: 'Early reveal', font: 'Inter', color: '#ffffff', position: 'bottom-left', animation: 'fade' },
          },
        ],
      },
    });
    const map = analyzeAttention({ channel: CHANNEL, timelinePlan: timeline });
    expect(map.risks.some((risk) => risk.kind === 'premature-reveal')).toBe(true);
    expect(map.risks.some((risk) => risk.kind === 'delayed-visual-response')).toBe(true);
  });

  it('recommends replacements only from the approved VisualPlan', () => {
    const timeline = plan({
      regions: [
        { id: 'region-sc1', kind: 'scene', startMs: 800, endMs: 10800, sceneId: 'sc1', assetRefs: ['pexels:a1'], label: '' },
        { id: 'region-sc2', kind: 'scene', startMs: 10800, endMs: 20800, sceneId: 'sc2', assetRefs: ['pexels:a1'], label: '' },
      ],
      metadata: { ...plan().metadata, durationMs: 20800 },
    });
    const visualPlan: VisualPlan = {
      schemaVersion: '1.0.0',
      scriptId: 'script-1',
      scenes: [
        {
          sceneId: 'sc2',
          cameraIntent: 'wide',
          visualStyle: 'documentary',
          motionNotes: 'static',
          expectedDurationSec: 10,
          transition: 'hard-cut',
          graphicOpportunities: [],
          selectedAssets: [candidate('a1', 8)],
          alternativeAssets: [candidate('a9', 7)],
          fallbackAssets: [],
          licenseMetadata: [
            { license: 'free', commercialUse: true, attributionRequired: false, aiGenerationAllowed: true, verified: true },
          ],
          generationDecisions: [],
          confidence: 0.9,
        },
      ],
      visualMemory: { assetUses: { 'pexels:a1': 1 }, maxUsesPerAsset: 2 },
      overallConfidence: 0.9,
    };
    const map = analyzeAttention({ channel: CHANNEL, timelinePlan: timeline, visualPlan });
    const risk = map.risks.find((entry) => entry.kind === 'repeated-footage')!;
    expect(risk.recommendation).toContain('VisualPlan');
    expect(risk.recommendation).not.toContain('search');
  });

  it('computes predicted retention from risk levels', () => {
    const map = analyzeAttention({ channel: CHANNEL, timelinePlan: plan() });
    expect(map.predictedRetention).toBeGreaterThanOrEqual(0);
    expect(map.predictedRetention).toBeLessThanOrEqual(1);
    const dirty = analyzeAttention({
      channel: CHANNEL,
      timelinePlan: plan({
        regions: [
          { id: 'region-sc1', kind: 'scene', startMs: 800, endMs: 10800, sceneId: 'sc1', assetRefs: ['pexels:a1'], label: '' },
          { id: 'region-sc2', kind: 'scene', startMs: 10800, endMs: 20800, sceneId: 'sc2', assetRefs: ['pexels:a1'], label: '' },
        ],
        metadata: { ...plan().metadata, durationMs: 20800 },
      }),
    });
    expect(dirty.predictedRetention).toBeLessThan(map.predictedRetention);
  });
});

function candidate(providerItemId: string, score: number): CandidateAsset {
  return {
    asset: { provider: 'pexels', providerItemId, kind: 'video', url: 'https://example.com/u.mp4', license: 'free', score, tags: [] },
    query: 'ocean trench',
    source: 'stock' as const,
    score: {
      overall: score,
      narrationMatch: score,
      semanticRelevance: score,
      narrationAlignment: score,
      storyImportance: 8,
      novelty: 8,
      temporalFit: 8,
      visualQuality: score,
      authenticity: score,
      motionQuality: score,
      emotionalFit: score,
      technicalQuality: score,
      licenseConfidence: score,
      providerConfidence: score,
      generationCost: score,
    },
    rationale: 'fixture',
  };
}
