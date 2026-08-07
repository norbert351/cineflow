import { describe, expect, it } from 'vitest';
import { editPlanSchema, type ChannelConfig, type CreativeBlueprint, type ScenePlan, type SceneShot, type ScriptReport, type VisualPlan } from '@cineflow/shared';
import { buildTimelinePlan } from '@cineflow/timeline';
import { buildEditPlan } from './director.js';
import { analyzeEdit } from './analysis.js';
import { planAudioInteractions } from './audio.js';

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
    estimatedDurationSec: 30,
    wordCount: 40,
    readingTimeSec: 16,
    narration: [
      { chapterId: 'chapter-1', title: 'The Deep', paragraphs: [{ text: 'The deep ocean hides many secrets. Light fades quickly.', sourceIds: [], visualCues: [] }] },
      { chapterId: 'chapter-2', title: 'The Trenches', paragraphs: [{ text: 'Trenches carve the seafloor. Pressure crushes everything.', sourceIds: [], visualCues: [] }] },
      { chapterId: 'chapter-3', title: 'The Pressure', paragraphs: [{ text: 'Nothing survives down there. Not even light.', sourceIds: [], visualCues: [] }] },
    ],
    chapterBreakdown: [
      { id: 'chapter-1', title: 'The Deep', goal: 'g', keyFacts: [], visualOpportunities: [], narrationGoal: 'n', emotionalObjective: 'e', expectedDurationSec: 10, transition: 'fade' },
      { id: 'chapter-2', title: 'The Trenches', goal: 'g', keyFacts: [], visualOpportunities: [], narrationGoal: 'n', emotionalObjective: 'e', expectedDurationSec: 10, transition: 'fade' },
      { id: 'chapter-3', title: 'The Pressure', goal: 'g', keyFacts: [], visualOpportunities: [], narrationGoal: 'n', emotionalObjective: 'e', expectedDurationSec: 10, transition: 'fade' },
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

function visualScene(id: string): VisualPlan['scenes'][number] {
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
        score: { overall: 8, narrationMatch: 8, visualQuality: 8, authenticity: 8, motionQuality: 8, emotionalFit: 8, technicalQuality: 8, licenseConfidence: 8, providerConfidence: 8, generationCost: 10 },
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

function blueprint(): CreativeBlueprint {
  return {
    schemaVersion: '1.0.0',
    scriptId: 'script-1',
    openingEmotion: 'curiosity',
    primaryEmotion: 'curiosity',
    secondaryEmotion: 'wonder',
    endingEmotion: 'satisfaction',
    narrativeArc: ['curiosity'],
    emotionTimeline: [
      { chapterId: 'chapter-1', primary: 'curiosity', secondary: 'wonder', energy: 0.6, intensity: 0.8, viewerExpectation: 'see the deep', transitionEmotion: 'wonder' },
    ],
    retentionTimeline: [],
    chapterEnergy: [{ chapterId: 'chapter-1', mode: 'steady', energy: 0.5, sentenceLength: 'medium', density: 0.5 }],
    revealPlan: {
      questions: [],
      mysteries: [],
      delayedReveals: [],
      payoffs: [],
      conflict: [],
      resolution: 'satisfied',
    },
    transitionPlan: [],
    musicDirection: 'mysterious',
    silencePlan: [],
    visualDensityTargets: [{ chapterId: 'chapter-1', density: 0.5 }],
    audienceJourney: ['curious'],
    creativeConfidence: 0.9,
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

const RENDERER_FINGERPRINTS = ['ffmpeg', 'remotion', 'premiere', 'davinci', 'resolv', 'capcut', 'final cut', 'vegas'];

describe('editing director integration', () => {
  it('produces a valid, deterministic, renderer-agnostic EditPlan from the full mocked workflow', () => {
    // ResearchReport → ScriptReport → CreativeBlueprint → ScenePlan → VisualPlan → TimelinePlan → EditPlan
    const shots = [sceneShot('sc1'), sceneShot('sc2'), sceneShot('sc3')];
    const timeline = buildTimelinePlan({
      channel: CHANNEL,
      script: script(),
      scenePlan: scenePlan(shots),
      visualPlan: visualPlan(shots.map((shot) => visualScene(shot.id))),
    });
    expect(timeline.validation.passed).toBe(true);

    const editPlan = buildEditPlan({
      channel: CHANNEL,
      script: script(),
      creativeBlueprint: blueprint(),
      scenePlan: scenePlan(shots),
      visualPlan: visualPlan(shots.map((shot) => visualScene(shot.id))),
      timelinePlan: timeline,
    });

    const parsed = editPlanSchema.safeParse(editPlan);
    expect(parsed.success).toBe(true);

    // Deterministic and executable: every decision is traceable and complete.
    expect(editPlan.decisions.length).toBeGreaterThan(0);
    for (const decision of editPlan.decisions) {
      expect(decision.decisionId.length).toBeGreaterThan(0);
      expect(decision.reason.length).toBeGreaterThan(0);
      expect(decision.source.length).toBeGreaterThan(0);
      expect(decision.expectedEffect.length).toBeGreaterThan(0);
      expect(decision.regionId.length).toBeGreaterThan(0);
      expect(decision.priority).toBeGreaterThanOrEqual(0);
      expect(decision.confidence).toBeGreaterThanOrEqual(0);
    }

    // Every region referenced exists in the timeline.
    const regionIds = new Set(timeline.regions.map((region) => region.id));
    for (const decision of editPlan.decisions) {
      expect(regionIds.has(decision.regionId)).toBe(true);
    }

    // Maps are populated and structurally complete.
    expect(editPlan.transitionMap.entries.length).toBeGreaterThan(0);
    expect(editPlan.motionMap.entries.length).toBeGreaterThan(0);
    expect(editPlan.attentionMap.predictedRetention).toBeGreaterThan(0);
    expect(editPlan.audioInteractionMap.entries.length).toBeGreaterThan(0);
    expect(editPlan.rhythmMap.metrics.sceneCount).toBe(3);

    // No renderer-specific logic leaks into the plan.
    const serialized = JSON.stringify(editPlan).toLowerCase();
    for (const fingerprint of RENDERER_FINGERPRINTS) {
      expect(serialized).not.toContain(fingerprint);
    }

    // Review gate: approval only when no high or critical issues remain.
    expect(editPlan.review.passed).toBe(true);
    expect(editPlan.approvalStatus).toBe('approved');
    expect(editPlan.qualityScore).toBeGreaterThanOrEqual(0.8);
    const blocking = editPlan.review.issues.filter((issue) => issue.severity === 'high' || issue.severity === 'critical');
    expect(blocking).toHaveLength(0);
  });

  it('runs the revision loop to a bounded end when the first review fails', () => {
    const shots = [sceneShot('sc1'), sceneShot('sc2'), sceneShot('sc3')];
    const timeline = buildTimelinePlan({
      channel: CHANNEL,
      script: script(),
      scenePlan: scenePlan(shots),
      visualPlan: visualPlan(shots.map((shot) => visualScene(shot.id))),
    });

    const editPlan = buildEditPlan({
      channel: CHANNEL,
      timelinePlan: timeline,
      passThreshold: 0.95,
      maxRevisions: 3,
    });

    const parsed = editPlanSchema.safeParse(editPlan);
    expect(parsed.success).toBe(true);
    expect(editPlan.revisionHistory.entries.length).toBeLessThanOrEqual(3);
    expect(editPlan.approvalStatus).toMatch(/^(approved|pending)$/);
    if (editPlan.approvalStatus === 'approved') {
      expect(editPlan.qualityScore).toBeGreaterThanOrEqual(0.95);
    }
  });

  it('stays inside the edit vocabulary and never touches assets or narration', () => {
    const shots = [sceneShot('sc1'), sceneShot('sc2')];
    const timeline = buildTimelinePlan({
      channel: CHANNEL,
      script: script(),
      scenePlan: scenePlan(shots),
      visualPlan: visualPlan(shots.map((shot) => visualScene(shot.id))),
    });
    const editPlan = buildEditPlan({ channel: CHANNEL, timelinePlan: timeline });

    const types = new Set(editPlan.decisions.map((decision) => decision.type));
    for (const type of types) {
      expect([
        'cut', 'trim', 'hold', 'extend', 'replace', 'reorder', 'transition', 'speed-change',
        'zoom', 'pan', 'crop', 'reframe', 'motion', 'overlay', 'graphic', 'caption-emphasis',
        'audio-ducking', 'sfx-cue', 'music-change', 'silence', 'freeze-frame', 'punch-in', 'punch-out',
      ]).toContain(type);
    }

    const serialized = JSON.stringify(editPlan).toLowerCase();
    expect(serialized).not.toContain('pexels');
  });

  it('exposes the analysis and audio planning stages', () => {
    const shots = [sceneShot('sc1'), sceneShot('sc2'), sceneShot('sc3')];
    const timeline = buildTimelinePlan({
      channel: CHANNEL,
      script: script(),
      scenePlan: scenePlan(shots),
      visualPlan: visualPlan(shots.map((shot) => visualScene(shot.id))),
    });
    const analysis = analyzeEdit({ channel: CHANNEL, creativeBlueprint: blueprint(), timelinePlan: timeline });
    expect(analysis.blueprintTone).toBeDefined();
    const interactions = planAudioInteractions({ timelinePlan: timeline, analysis });
    expect(interactions.length).toBeGreaterThan(0);
    expect(interactions.every((interaction) => interaction.reason.length > 0)).toBe(true);
  });
});
