import { describe, expect, it } from 'vitest';
import type { ChannelConfig, ScenePlan, SceneShot, ScriptReport, VisualPlan } from '@cineflow/shared';
import { buildSequence } from '@cineflow/sequencing';
import { buildSynchronizationMap, splitSentences, wordCount } from './sync.js';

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

function scriptReport(narration: ScriptReport['narration']): ScriptReport {
  return {
    schemaVersion: '1.0.0',
    topic: 'ocean',
    title: 'Deep Ocean',
    alternativeTitles: [],
    selectedHook: {
      id: 'h1',
      type: 'question',
      text: 'What lies beneath?',
      curiosity: 0.8,
      novelty: 0.7,
      retention: 0.8,
      audienceFit: 0.8,
      overall: 0.8,
      sourceIds: [],
    },
    hook: 'What lies beneath?',
    estimatedDurationSec: 20,
    wordCount: 40,
    readingTimeSec: 16,
    narration,
    chapterBreakdown: [
      { id: 'chapter-1', title: 'The Deep', goal: 'hook', keyFacts: [], visualOpportunities: [], narrationGoal: 'x', emotionalObjective: 'curiosity', expectedDurationSec: 10, transition: 'fade' },
    ],
    storyBeats: [
      { id: 'b1', type: 'opening', label: 'open', intent: 'x', sourceIds: [] },
    ],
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
    storyboard: [
      { sceneId: scenes[0]!.id, purpose: 'establish', visualDescription: 'x', cameraDirection: 'y', motionIntent: 'z', transition: 'hard-cut', timing: '10s', expectedAssets: [], graphicPlaceholders: [], audioNotes: 'a' },
    ],
    continuity: { violations: [], passed: true },
    timing: scenes.map((scene) => ({ sceneId: scene.id, durationSec: 10, attentionCurve: 'hold' as const })),
    totalDurationSec: scenes.length * 10,
    sceneConfidence: 0.9,
  };
}

function visualScene(id: string) {
  return {
    sceneId: id,
    cameraIntent: 'slow push in',
    visualStyle: 'documentary' as const,
    motionNotes: 'steady',
    expectedDurationSec: 10,
    transition: 'hard-cut' as const,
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
  };
}

function makePlan(scenes: SceneShot[], narration: ScriptReport['narration']) {
  const plan = scenePlan(scenes);
  const visual = {
    schemaVersion: '1.0.0',
    scriptId: 'script-1',
    scenes: scenes.map((scene) => visualScene(scene.id)),
    visualMemory: { assetUses: {}, maxUsesPerAsset: 3 },
    overallConfidence: 0.9,
  } as VisualPlan;
  const sequence = buildSequence({ channel: CHANNEL, scenePlan: plan, visualPlan: visual });
  const script = scriptReport(narration);
  return buildSynchronizationMap({ channel: CHANNEL, script, scenePlan: plan, sequence });
}

describe('buildSynchronizationMap', () => {
  it('maps every narration sentence to an exact range inside its scene', () => {
    const sync = makePlan(
      [sceneShot('sc1', { narrationRef: 'chapter-1' })],
      [{ chapterId: 'chapter-1', title: 'The Deep', paragraphs: [{ text: 'The deep ocean hides many secrets. Light fades quickly.', sourceIds: [], visualCues: [] }] }],
    );
    const clipStart = 800; // pre-roll
    const clipEnd = 10800;
    expect(sync.narration).toHaveLength(2);
    for (const entry of sync.narration) {
      expect(entry.sceneId).toBe('sc1');
      expect(entry.startMs).toBeGreaterThanOrEqual(clipStart);
      expect(entry.endMs).toBeLessThanOrEqual(clipEnd);
      expect(entry.endMs).toBeGreaterThan(entry.startMs);
      expect(entry.wpm).toBeGreaterThan(0);
    }
    // sentences are ordered and contiguous
    expect(sync.narration[1]!.startMs).toBe(sync.narration[0]!.endMs);
  });

  it('splits paragraph text into sentences', () => {
    const parts = splitSentences('First sentence. Second one! And a third?');
    expect(parts).toEqual(['First sentence.', 'Second one!', 'And a third?']);
    expect(wordCount('one two three')).toBe(3);
    expect(wordCount('')).toBe(1);
  });

  it('distributes scene time proportionally to word counts', () => {
    const sync = makePlan(
      [sceneShot('sc1', { narrationRef: 'chapter-1' })],
      [{ chapterId: 'chapter-1', title: 'The Deep', paragraphs: [{ text: 'A B C D E. X.', sourceIds: [], visualCues: [] }] }],
    );
    // first sentence has 5 words, second has 1 -> first takes ~5/6 of the scene
    const first = sync.narration[0]!;
    const second = sync.narration[1]!;
    expect(first.endMs - first.startMs).toBeGreaterThan(second.endMs - second.startMs);
  });

  it('leaves no narration for scenes without a matching chapter', () => {
    const sync = makePlan(
      [sceneShot('sc1', { narrationRef: 'missing-chapter' })],
      [{ chapterId: 'chapter-1', title: 'The Deep', paragraphs: [{ text: 'A B C.', sourceIds: [], visualCues: [] }] }],
    );
    expect(sync.narration).toHaveLength(0);
  });

  it('places silence entries for silence opportunities and gaps', () => {
    const sync = makePlan(
      [sceneShot('sc1'), sceneShot('sc2', { silenceOpportunity: true })],
      [{ chapterId: 'chapter-1', title: 'The Deep', paragraphs: [{ text: 'A B C.', sourceIds: [], visualCues: [] }] }],
    );
    const silence = sync.silence.filter((entry) => entry.sceneId === 'sc2');
    expect(silence.length).toBeGreaterThan(0);
    expect(silence[0]!.kind).toBe('silence');
  });

  it('schedules music across scenes with meaningful intensity', () => {
    const sync = makePlan(
      [sceneShot('sc1', { musicIntensity: 0.8 }), sceneShot('sc2', { musicIntensity: 0.1 })],
      [{ chapterId: 'chapter-1', title: 'The Deep', paragraphs: [{ text: 'A B C.', sourceIds: [], visualCues: [] }] }],
    );
    const musicScenes = sync.music.map((entry) => entry.sceneId);
    expect(musicScenes).toContain('sc1');
    expect(musicScenes).not.toContain('sc2');
  });

  it('schedules sfx for high-priority sound scenes', () => {
    const sync = makePlan(
      [sceneShot('sc1', { soundPriority: 'high' }), sceneShot('sc2', { soundPriority: 'none' })],
      [{ chapterId: 'chapter-1', title: 'The Deep', paragraphs: [{ text: 'A B C.', sourceIds: [], visualCues: [] }] }],
    );
    const sfxScenes = sync.sfx.map((entry) => entry.sceneId);
    expect(sfxScenes).toContain('sc1');
    expect(sfxScenes).not.toContain('sc2');
  });

  it('mirrors transition boundaries in the sync map', () => {
    const sync = makePlan(
      [sceneShot('sc1'), sceneShot('sc2', { transitionStyle: 'cross-dissolve' })],
      [{ chapterId: 'chapter-1', title: 'The Deep', paragraphs: [{ text: 'A B C.', sourceIds: [], visualCues: [] }] }],
    );
    expect(sync.transitions.length).toBeGreaterThan(0);
    const transition = sync.transitions[0]!;
    expect(transition.kind).toBe('transition');
    expect(transition.endMs).toBeGreaterThan(transition.startMs);
  });

  it('produces a complete synchronization map shape', () => {
    const sync = makePlan(
      [sceneShot('sc1')],
      [{ chapterId: 'chapter-1', title: 'The Deep', paragraphs: [{ text: 'A B C.', sourceIds: [], visualCues: [] }] }],
    );
    expect(sync.music).toBeDefined();
    expect(sync.sfx).toBeDefined();
    expect(sync.silence).toBeDefined();
    expect(sync.transitions).toBeDefined();
    expect(sync.narration.length).toBeGreaterThan(0);
  });
});
