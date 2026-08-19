import { describe, expect, it } from 'vitest';
import type { ChannelConfig, ScenePlan, SceneShot, ScriptReport, VisualPlan } from '@cineflow/shared';
import {
  buildTimelinePlan,
  DEFAULT_FPS,
  DEFAULT_RESOLUTION,
} from './builder.js';
import {
  framesToMs,
  msToFrames,
  msToTimecode,
  timecodeToMs,
  snapToFrameMs,
  frameDurationMs,
  formatMs,
  nominalToRealDropFrame,
  realToNominalDropFrame,
} from './frames.js';
import { aspectRatioFor, defaultTimecodeMode, buildTimelineMetadata } from './model.js';
import { cloneTimelinePlan, deserializeTimelinePlan, serializeTimelinePlan } from './serialize.js';
import { assertValidTimelinePlan, structuralIssues } from './validate.js';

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
    narration: [
      { chapterId: 'chapter-1', title: 'The Deep', paragraphs: [{ text: 'The deep ocean hides many secrets. Light fades quickly.', sourceIds: [], visualCues: [] }] },
      { chapterId: 'chapter-2', title: 'The Trenches', paragraphs: [{ text: 'Trenches carve the seafloor. Pressure crushes everything.', sourceIds: [], visualCues: [] }] },
    ],
    chapterBreakdown: [
      { id: 'chapter-1', title: 'The Deep', goal: 'g', keyFacts: [], visualOpportunities: [], narrationGoal: 'n', emotionalObjective: 'e', expectedDurationSec: 10, transition: 'fade' },
      { id: 'chapter-2', title: 'The Trenches', goal: 'g', keyFacts: [], visualOpportunities: [], narrationGoal: 'n', emotionalObjective: 'e', expectedDurationSec: 10, transition: 'fade' },
    ],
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

function scenePlan(scenes: SceneShot[]): ScenePlan {
  return {
    schemaVersion: '1.0.0',
    scriptId: 'script-1',
    scenes,
    storyboard: [{ sceneId: scenes[0]!.id, purpose: 'establish', visualDescription: 'x', cameraDirection: 'y', motionIntent: 'z', transition: 'hard-cut', timing: '10s', expectedAssets: [], graphicPlaceholders: [], audioNotes: 'a' }],
    continuity: { violations: [], passed: true },
    timing: scenes.map((scene) => ({ sceneId: scene.id, durationSec: 10, attentionCurve: 'hold' as const })),
    totalDurationSec: scenes.length * 10,
    sceneConfidence: 0.9,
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

function visualPlan(scenes: VisualPlan['scenes'][number][]): VisualPlan {
  return {
    schemaVersion: '1.0.0',
    scriptId: 'script-1',
    scenes,
    visualMemory: { assetUses: {}, maxUsesPerAsset: 3 },
    overallConfidence: 0.9,
  };
}

describe('frame accuracy', () => {
  it('converts milliseconds to frames and back', () => {
    expect(msToFrames(1000, 30)).toBe(30);
    expect(framesToMs(30, 30)).toBe(1000);
    expect(frameDurationMs(30)).toBeCloseTo(33.33, 1);
    expect(frameDurationMs(23.976)).toBeCloseTo(41.7, 0);
  });

  it('snaps to frame boundaries', () => {
    expect(snapToFrameMs(1001, 30)).toBe(1000);
    expect(snapToFrameMs(1016, 30)).toBe(1000);
    expect(snapToFrameMs(1017, 30)).toBeCloseTo(1033.333, 3);
  });

  it('formats non-drop-frame timecode', () => {
    expect(msToTimecode(0, 30, 'non-drop-frame')).toBe('00:00:00:00');
    expect(msToTimecode(1000, 30, 'non-drop-frame')).toBe('00:00:01:00');
    expect(msToTimecode(61000, 30, 'non-drop-frame')).toBe('00:01:01:00');
  });

  it('formats drop-frame timecode with a semicolon', () => {
    const tc = msToTimecode(60000, 29.97, 'drop-frame');
    expect(tc).toMatch(/^\d{2}:\d{2}:\d{2};\d{2}$/);
  });

  it('round-trips timecode to milliseconds', () => {
    expect(timecodeToMs('00:01:00:00', 30)).toBe(60000);
    const tc = msToTimecode(123456, 29.97, 'drop-frame');
    const back = timecodeToMs(tc, 29.97);
    expect(Math.abs(back - 123456)).toBeLessThanOrEqual(100);
  });

  it('drop-frame compensation is invertible', () => {
    for (const frames of [0, 1798, 17982, 35964, 107892]) {
      const nominal = realToNominalDropFrame(frames, 29.97);
      const real = nominalToRealDropFrame(nominal, 29.97);
      expect(Math.abs(real - frames)).toBeLessThanOrEqual(2);
    }
  });

  it('formats clock time', () => {
    expect(formatMs(0)).toBe('00:00:00.000');
    expect(formatMs(61001)).toBe('00:01:01.001');
  });
});

describe('timeline model', () => {
  it('infers aspect ratios from resolutions', () => {
    expect(aspectRatioFor({ width: 1920, height: 1080 })).toBe('16:9');
    expect(aspectRatioFor({ width: 1080, height: 1920 })).toBe('9:16');
    expect(aspectRatioFor({ width: 1080, height: 1080 })).toBe('1:1');
  });

  it('defaults timecode mode by frame rate', () => {
    expect(defaultTimecodeMode(30)).toBe('non-drop-frame');
    expect(defaultTimecodeMode(29.97)).toBe('drop-frame');
    expect(defaultTimecodeMode(23.976)).toBe('drop-frame');
    expect(defaultTimecodeMode(24)).toBe('non-drop-frame');
  });

  it('builds metadata with defaults', () => {
    const metadata = buildTimelineMetadata({ fps: DEFAULT_FPS, resolution: DEFAULT_RESOLUTION, durationMs: 10000 });
    expect(metadata.timebase).toBe('milliseconds');
    expect(metadata.vfrAware).toBe(false);
    expect(metadata.aspectRatio).toBe('16:9');
  });
});

describe('timeline serialization', () => {
  it('round-trips a built plan losslessly', () => {
    const plan = buildTimelinePlan({
      channel: CHANNEL,
      script: script(),
      scenePlan: scenePlan([sceneShot('sc1'), sceneShot('sc2', { narrationRef: 'chapter-2' })]),
      visualPlan: visualPlan([visualScene('sc1'), visualScene('sc2')]),
    });
    const json = serializeTimelinePlan(plan);
    const restored = deserializeTimelinePlan(json);
    expect(restored).toEqual(plan);
  });

  it('rejects invalid JSON and invalid contracts', () => {
    expect(() => deserializeTimelinePlan('{not json')).toThrow();
    expect(() => deserializeTimelinePlan('{"planId": 1}')).toThrow();
  });

  it('clones independently of the source', () => {
    const plan = buildTimelinePlan({
      channel: CHANNEL,
      script: script(),
      scenePlan: scenePlan([sceneShot('sc1')]),
      visualPlan: visualPlan([visualScene('sc1')]),
    });
    const clone = cloneTimelinePlan(plan);
    clone.metadata.durationMs = 1;
    expect(plan.metadata.durationMs).not.toBe(1);
  });
});

describe('structural validation', () => {
  it('passes on a built plan', () => {
    const plan = buildTimelinePlan({
      channel: CHANNEL,
      script: script(),
      scenePlan: scenePlan([sceneShot('sc1')]),
      visualPlan: visualPlan([visualScene('sc1')]),
    });
    expect(structuralIssues(plan)).toEqual([]);
    expect(assertValidTimelinePlan(plan)).toEqual(plan);
  });

  it('flags unknown track references', () => {
    const plan = buildTimelinePlan({
      channel: CHANNEL,
      script: script(),
      scenePlan: scenePlan([sceneShot('sc1')]),
      visualPlan: visualPlan([visualScene('sc1')]),
    });
    plan.layers[0]!.trackId = 'nope';
    expect(structuralIssues(plan).some((issue) => issue.detail.includes('unknown track'))).toBe(true);
  });

  it('rejects structurally broken plans', () => {
    expect(() => assertValidTimelinePlan({ nope: true })).toThrow();
  });
});

describe('buildTimelinePlan', () => {
  it('produces a contract-valid plan with all required sections', () => {
    const plan = buildTimelinePlan({
      channel: CHANNEL,
      script: script(),
      scenePlan: scenePlan([sceneShot('sc1'), sceneShot('sc2')]),
      visualPlan: visualPlan([visualScene('sc1'), visualScene('sc2')]),
    });
    expect(plan.schemaVersion).toBe('1.0.0');
    expect(plan.metadata.fps).toBe(30);
    expect(plan.metadata.resolution).toEqual({ width: 1920, height: 1080 });
    expect(plan.tracks.length).toBe(11);
    expect(plan.layers.length).toBeGreaterThan(10);
    expect(plan.regions.some((region) => region.kind === 'scene')).toBe(true);
    expect(plan.regions.some((region) => region.kind === 'pre-roll')).toBe(true);
    expect(plan.regions.some((region) => region.kind === 'post-roll')).toBe(true);
    expect(plan.transitions.length).toBe(1);
    expect(plan.effects.length).toBeGreaterThan(0);
    expect(plan.captions.enabled).toBe(true);
    expect(plan.graphics.entries.length).toBeGreaterThan(0);
    expect(plan.synchronization.narration.length).toBeGreaterThan(0);
    expect(plan.validation).toBeDefined();
    expect(plan.confidence.overall).toBeGreaterThanOrEqual(0);
  });

  it('maps every narration sentence to an exact range inside its scene', () => {
    const plan = buildTimelinePlan({
      channel: CHANNEL,
      script: script(),
      scenePlan: scenePlan([sceneShot('sc1', { narrationRef: 'chapter-1' }), sceneShot('sc2', { narrationRef: 'chapter-2' })]),
      visualPlan: visualPlan([visualScene('sc1'), visualScene('sc2')]),
    });
    const regionByScene = new Map(plan.regions.filter((region) => region.kind === 'scene').map((region) => [region.sceneId, region]));
    expect(plan.synchronization.narration).toHaveLength(4);
    for (const entry of plan.synchronization.narration) {
      const region = regionByScene.get(entry.sceneId)!;
      expect(entry.startMs).toBeGreaterThanOrEqual(region.startMs);
      expect(entry.endMs).toBeLessThanOrEqual(region.endMs);
    }
  });

  it('respects custom frame accuracy options', () => {
    const plan = buildTimelinePlan({
      channel: CHANNEL,
      script: script(),
      scenePlan: scenePlan([sceneShot('sc1')]),
      visualPlan: visualPlan([visualScene('sc1')]),
      fps: 23.976,
      resolution: { width: 1080, height: 1920 },
      timecodeMode: 'drop-frame',
      vfrAware: true,
    });
    expect(plan.metadata.fps).toBe(23.976);
    expect(plan.metadata.aspectRatio).toBe('9:16');
    expect(plan.metadata.timecodeMode).toBe('drop-frame');
    expect(plan.metadata.vfrAware).toBe(true);
  });

  it('runs the revision loop within the channel budget', () => {
    const strict = {
      ...CHANNEL,
      qualityGate: { passThreshold: 10, maxRevisions: 2 },
    };
    const plan = buildTimelinePlan({
      channel: strict,
      script: script(),
      scenePlan: scenePlan([sceneShot('sc1')]),
      visualPlan: visualPlan([visualScene('sc1')]),
    });
    expect(plan.confidence.revision).toBeLessThanOrEqual(2);
    expect(plan.confidence.overall).toBeGreaterThanOrEqual(0);
  });

  it('is deterministic across builds', () => {
    const input = {
      channel: CHANNEL,
      script: script(),
      scenePlan: scenePlan([sceneShot('sc1'), sceneShot('sc2', { narrationRef: 'chapter-2' })]),
      visualPlan: visualPlan([visualScene('sc1'), visualScene('sc2')]),
    };
    const first = serializeTimelinePlan(buildTimelinePlan(input));
    const second = serializeTimelinePlan(buildTimelinePlan(input));
    expect(first).toBe(second);
  });

  it('records source references for every input report', () => {
    const plan = buildTimelinePlan({
      channel: CHANNEL,
      script: script(),
      scenePlan: scenePlan([sceneShot('sc1')]),
      visualPlan: visualPlan([visualScene('sc1')]),
    });
    expect(plan.sourceRefs.scriptReport).toBe('1.0.0');
    expect(plan.sourceRefs.scenePlan).toBe('1.0.0');
    expect(plan.sourceRefs.visualPlan).toBe('1.0.0');
    expect(plan.scriptId).toBe('script-1');
  });
});
