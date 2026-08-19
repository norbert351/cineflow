import { describe, expect, it } from 'vitest';
import type { ChannelConfig, ScenePlan, SceneShot, ScriptReport, VisualPlan } from '@cineflow/shared';
import { buildSequence } from '@cineflow/sequencing';
import { buildCuePlan } from './cues.js';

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

function script(): ScriptReport {
  return {
    schemaVersion: '1.0.0',
    topic: 'ocean',
    title: 'Deep Ocean',
    alternativeTitles: [],
    selectedHook: { id: 'h1', type: 'question', text: 'q', curiosity: 0.8, novelty: 0.7, retention: 0.8, audienceFit: 0.8, overall: 0.8, sourceIds: [] },
    hook: 'q',
    estimatedDurationSec: 20,
    wordCount: 20,
    readingTimeSec: 8,
    narration: [{ chapterId: 'chapter-1', title: 'The Deep', paragraphs: [{ text: 'A B C.', sourceIds: [], visualCues: [] }] }],
    chapterBreakdown: [{ id: 'chapter-1', title: 'The Deep', goal: 'g', keyFacts: [], visualOpportunities: [], narrationGoal: 'n', emotionalObjective: 'e', expectedDurationSec: 10, transition: 'fade' }],
    storyBeats: [{ id: 'b1', type: 'opening', label: 'open', intent: 'x', sourceIds: [] }],
    visualCues: [],
    citationReferences: [],
    transitionNotes: [],
    musicSuggestions: [],
    emotionalCurve: [{ label: 'curiosity', intensity: 0.8 }],
    seoKeywords: [],
    thumbnailIdeas: [],
    confidence: 0.9,
  };
}

function makeInput(scenes: SceneShot[], visualOverrides: Array<Record<string, unknown>>) {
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
    scenes: scenes.map((scene, index) => ({
      sceneId: scene.id,
      cameraIntent: 'slow push in',
      visualStyle: 'documentary' as const,
      motionNotes: 'steady',
      expectedDurationSec: 10,
      transition: 'hard-cut' as const,
      graphicOpportunities: (visualOverrides[index]?.graphicOpportunities as string[] | undefined) ?? [],
      selectedAssets: [
        {
          asset: { provider: 'pexels', providerItemId: `a-${scene.id}`, kind: 'video' as const, url: `https://example.com/${scene.id}.mp4`, license: 'free' as const, score: 8, tags: [], durationMs: 8000 },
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
    })),
    visualMemory: { assetUses: {}, maxUsesPerAsset: 3 },
    overallConfidence: 0.9,
  };
  const sequence = buildSequence({ channel: CHANNEL, scenePlan, visualPlan });
  return buildCuePlan({ channel: CHANNEL, scenePlan, visualPlan, script: script(), sequence });
}

describe('buildCuePlan', () => {
  it('schedules a lower third for the first scene of a chapter', () => {
    const plan = makeInput([sceneShot('sc1')], [{}]);
    const lower = plan.cuePoints.find((cue) => cue.kind === 'lower-third');
    expect(lower).toBeDefined();
    expect(lower!.sceneId).toBe('sc1');
    expect(lower!.atMs).toBeGreaterThanOrEqual(800);
    expect(plan.graphics.entries.some((entry) => entry.kind === 'lower-third')).toBe(true);
  });

  it('schedules a map cue when the scene requires a map', () => {
    const plan = makeInput([sceneShot('sc1', { requiredVisualType: 'map' })], [{}]);
    expect(plan.cuePoints.some((cue) => cue.kind === 'map')).toBe(true);
    expect(plan.graphics.entries.some((entry) => entry.kind === 'map-overlay')).toBe(true);
  });

  it('schedules a chart cue from graphic opportunities', () => {
    const plan = makeInput([sceneShot('sc1')], [{ graphicOpportunities: ['growth chart'] }]);
    expect(plan.cuePoints.some((cue) => cue.kind === 'chart')).toBe(true);
    expect(plan.graphics.entries.some((entry) => entry.kind === 'chart')).toBe(true);
  });

  it('schedules a callout cue from graphic opportunities', () => {
    const plan = makeInput([sceneShot('sc1')], [{ graphicOpportunities: ['callout box'] }]);
    expect(plan.cuePoints.some((cue) => cue.kind === 'callout')).toBe(true);
  });

  it('keeps cue timing inside the scene bounds', () => {
    const plan = makeInput([sceneShot('sc1')], [{ graphicOpportunities: ['map', 'chart', 'label', 'infographic'] }]);
    for (const cue of plan.cuePoints) {
      expect(cue.atMs).toBeGreaterThanOrEqual(800);
      expect(cue.atMs + cue.durationMs).toBeLessThanOrEqual(10800);
    }
  });

  it('adds timeline markers at retention anchors', () => {
    const plan = makeInput([sceneShot('sc1'), sceneShot('sc2'), sceneShot('sc3')], [{}, {}, {}]);
    expect(plan.cuePoints.some((cue) => cue.kind === 'timeline-marker')).toBe(true);
  });

  it('adds progress indicators at chapter starts', () => {
    const plan = makeInput([sceneShot('sc1', { narrationRef: 'chapter-1' }), sceneShot('sc2', { narrationRef: 'chapter-2' })], [{}, {}]);
    expect(plan.cuePoints.some((cue) => cue.kind === 'progress-indicator')).toBe(true);
  });

  it('deduplicates cues that share scene, kind, and time', () => {
    const plan = makeInput([sceneShot('sc1')], [{ graphicOpportunities: ['label'] }]);
    const labels = plan.cuePoints.filter((cue) => cue.kind === 'label');
    expect(labels.length).toBeLessThanOrEqual(1);
  });

  it('uses brand fonts and colors in graphics config', () => {
    const plan = makeInput([sceneShot('sc1')], [{ graphicOpportunities: ['chart'] }]);
    const chart = plan.graphics.entries.find((entry) => entry.kind === 'chart')!;
    expect(chart.config.font).toBe(CHANNEL.brand.fonts.heading);
    expect(chart.config.color).toBe('#0a3d62');
  });
});
