import { describe, expect, it } from 'vitest';
import type { ChannelConfig, ScenePlan, SceneShot, VisualPlan } from '@cineflow/shared';
import { buildSequence } from '@cineflow/sequencing';
import { buildEffectsSchedule } from './effects.js';

const CHANNEL: ChannelConfig = {
  schemaVersion: '1.0.0',
  name: 'deep-ocean',
  niche: 'ocean mysteries',
  brand: {
    name: 'Deep Ocean',
    colors: ['#0a3d62'],
    fonts: { heading: 'Merriweather', body: 'Inter' },
    watermark: { enabled: true, position: 'bottom-right' },
  },
  voice: { provider: 'elevenlabs', voice: 'narrator', speed: 1, pitch: 0 },
  tone: { style: 'documentary', pacing: 'measured', language: 'en' },
  pacing: { retentionEventEverySec: 15, maxStaticVisualSec: 8 },
  visual: { kenBurns: { enabled: true, intensity: 0.002 }, diversity: { minUniqueAssets: 20, maxUsesPerAsset: 3 } },
  music: { provider: 'pixabay-music', defaultMood: 'mysterious', duckingDb: 6 },
  captions: { enabled: true, style: 'bottom-center', maxCharsPerLine: 42 },
  thumbnail: { palette: 'channel', textStyle: 'bold headline' },
  qualityGate: { passThreshold: 8, maxRevisions: 3 },
  platform: { targets: ['youtube'] },
};

function sceneShot(id: string, overrides: Partial<SceneShot> = {}): SceneShot {
  return {
    id,
    narrationRef: 'chapter-1',
    startTimeSec: 0,
    endTimeSec: 10,
    estimatedDurationSec: 10,
    narrativePurpose: 'establish',
    viewerObjective: 'understand',
    emotion: 'curiosity',
    energy: 0.6,
    revealStage: 'setup',
    visualGoal: `visual goal ${id}`,
    primarySubject: `subject ${id}`,
    secondarySubject: '',
    action: 'reveal',
    location: 'ocean',
    historicalPeriod: '',
    timeOfDay: 'noon',
    requiredVisualType: 'stock-video',
    visualComplexity: 0.5,
    expectedMotion: 'slow push in',
    cameraLanguage: 'push-in',
    transitionStyle: 'hard-cut',
    soundPriority: 'low',
    musicIntensity: 0.5,
    silenceOpportunity: false,
    graphicOpportunity: false,
    expectedVisualDensity: 0.5,
    sceneConfidence: 0.9,
    ...overrides,
  };
}

function visualScene(id: string, overrides: Record<string, unknown> = {}): VisualPlan['scenes'][number] {
  return {
    sceneId: id,
    cameraIntent: 'slow push in',
    visualStyle: 'documentary',
    motionNotes: 'steady',
    expectedDurationSec: 10,
    transition: 'hard-cut',
    graphicOpportunities: [],
    selectedAssets: [
      {
        asset: { provider: 'pexels', providerItemId: `a-${id}`, kind: 'video' as const, url: `https://example.com/${id}.mp4`, license: 'free' as const, score: 8, tags: [], durationMs: 8000 },
        query: 'ocean',
        source: 'stock' as const,
        score: { overall: 8, narrationMatch: 8, semanticRelevance: 8, narrationAlignment: 8, storyImportance: 8, novelty: 8, temporalFit: 8, visualQuality: 8, authenticity: 8, motionQuality: 8, emotionalFit: 8, technicalQuality: 8, licenseConfidence: 8, providerConfidence: 8, generationCost: 10 },
        rationale: 'fits',
      },
    ],
    alternativeAssets: [],
    fallbackAssets: [],
    licenseMetadata: [{ license: 'free' as const, commercialUse: true, attributionRequired: false, aiGenerationAllowed: true, verified: true }],
    generationDecisions: [],
    confidence: 0.9,
    ...overrides,
  };
}

function schedule(scenes: SceneShot[], visuals: VisualPlan['scenes'][number][]) {
  const scenePlan: ScenePlan = {
    schemaVersion: '1.0.0',
    scriptId: 'script-1',
    scenes,
    storyboard: [{ sceneId: scenes[0]!.id, purpose: 'establish', visualDescription: 'x', cameraDirection: 'y', motionIntent: 'z', transition: 'hard-cut', timing: '10s', expectedAssets: [], graphicPlaceholders: [], audioNotes: 'a' }],
    continuity: { violations: [], passed: true },
    timing: scenes.map((scene) => ({ sceneId: scene.id, durationSec: 10, attentionCurve: 'hold' as const })),
    totalDurationSec: scenes.length * 10,
    sceneConfidence: 0.9,
  };
  const visualPlan: VisualPlan = {
    schemaVersion: '1.0.0',
    scriptId: 'script-1',
    scenes: visuals,
    visualMemory: { assetUses: {}, maxUsesPerAsset: 3 },
    overallConfidence: 0.9,
  };
  const sequence = buildSequence({ channel: CHANNEL, scenePlan, visualPlan });
  return buildEffectsSchedule({ channel: CHANNEL, scenePlan, visualPlan, sequence });
}

describe('buildEffectsSchedule', () => {
  it('schedules a zoom for push-in camera language', () => {
    const effects = schedule([sceneShot('sc1', { cameraLanguage: 'push-in' })], [visualScene('sc1')]);
    expect(effects.some((effect) => effect.kind === 'zoom')).toBe(true);
  });

  it('schedules a pan for pan and tracking cameras', () => {
    const effects = schedule([sceneShot('sc1', { cameraLanguage: 'pan' })], [visualScene('sc1')]);
    expect(effects.some((effect) => effect.kind === 'pan')).toBe(true);
  });

  it('schedules a speed ramp for slow motion', () => {
    const effects = schedule([sceneShot('sc1', { cameraLanguage: 'slow-motion' })], [visualScene('sc1')]);
    expect(effects.some((effect) => effect.kind === 'speed-ramp' && effect.params.rate === 0.5)).toBe(true);
  });

  it('schedules camera shake for handheld shots', () => {
    const effects = schedule([sceneShot('sc1', { cameraLanguage: 'handheld' })], [visualScene('sc1')]);
    expect(effects.some((effect) => effect.kind === 'camera-shake')).toBe(true);
  });

  it('schedules ken burns for static images when enabled', () => {
    const effects = schedule(
      [sceneShot('sc1', { requiredVisualType: 'stock-image', cameraLanguage: 'static' })],
      [visualScene('sc1')],
    );
    expect(effects.some((effect) => effect.kind === 'ken-burns')).toBe(true);
  });

  it('skips ken burns when the channel disables it', () => {
    const disabled = { ...CHANNEL, visual: { ...CHANNEL.visual, kenBurns: { enabled: false, intensity: 0 } } };
    const scenePlan: ScenePlan = {
      schemaVersion: '1.0.0',
      scriptId: 's',
      scenes: [sceneShot('sc1', { requiredVisualType: 'stock-image', cameraLanguage: 'static' })],
      storyboard: [{ sceneId: 'sc1', purpose: 'p', visualDescription: 'x', cameraDirection: 'y', motionIntent: 'z', transition: 'hard-cut', timing: 't', expectedAssets: [], graphicPlaceholders: [], audioNotes: 'a' }],
      continuity: { violations: [], passed: true },
      timing: [{ sceneId: 'sc1', durationSec: 10, attentionCurve: 'hold' as const }],
      totalDurationSec: 10,
      sceneConfidence: 0.9,
    };
    const visualPlan: VisualPlan = {
      schemaVersion: '1.0.0',
      scriptId: 's',
      scenes: [visualScene('sc1')],
      visualMemory: { assetUses: {}, maxUsesPerAsset: 3 },
      overallConfidence: 0.9,
    };
    const sequence = buildSequence({ channel: disabled, scenePlan, visualPlan });
    const effects = buildEffectsSchedule({ channel: disabled, scenePlan, visualPlan, sequence });
    expect(effects.some((effect) => effect.kind === 'ken-burns')).toBe(false);
  });

  it('schedules parallax and vignette from motion notes and style', () => {
    const effects = schedule(
      [sceneShot('sc1', { cameraLanguage: 'drone' })],
      [visualScene('sc1', { motionNotes: 'parallax drift', visualStyle: 'atmospheric' })],
    );
    expect(effects.some((effect) => effect.kind === 'parallax')).toBe(true);
    expect(effects.some((effect) => effect.kind === 'vignette')).toBe(true);
  });

  it('schedules motion blur for high-energy scenes', () => {
    const effects = schedule([sceneShot('sc1', { energy: 0.9 })], [visualScene('sc1')]);
    expect(effects.some((effect) => effect.kind === 'motion-blur')).toBe(true);
  });

  it('keeps every effect inside its scene range', () => {
    const effects = schedule([sceneShot('sc1'), sceneShot('sc2')], [visualScene('sc1'), visualScene('sc2')]);
    for (const effect of effects) {
      expect(effect.startMs).toBeGreaterThanOrEqual(800);
      expect(effect.endMs).toBeLessThanOrEqual(20800);
      expect(effect.endMs).toBeGreaterThan(effect.startMs);
    }
  });

  it('carries the asset ref and a priority on every effect', () => {
    const effects = schedule([sceneShot('sc1', { cameraLanguage: 'handheld' })], [visualScene('sc1')]);
    for (const effect of effects) {
      expect(effect.assetRef).toBe('pexels:a-sc1');
      expect(effect.priority).toBeGreaterThanOrEqual(0);
      expect(effect.keyframes).toEqual([]);
    }
  });
});
