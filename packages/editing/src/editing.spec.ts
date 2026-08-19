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
    storyboard: [{ sceneId: scenes[0]!.id, purpose: 'establish', visualDescription: 'x', cameraDirection: 'y', motionIntent: 'z', transition: 'hard-cut', timing: '3s', expectedAssets: [], graphicPlaceholders: [], audioNotes: 'a' }],
    continuity: { violations: [], passed: true },
    timing: scenes.map((scene) => ({ sceneId: scene.id, durationSec: 3, attentionCurve: 'hold' as const })),
    totalDurationSec: scenes.length * 3,
    sceneConfidence: 0.9,
  };
}

function visualScene(id: string, cameraIntent = 'slow push in', visualStyle: 'documentary' | 'cinematic' | 'educational' = 'documentary'): VisualPlan['scenes'][number] {
  return {
    sceneId: id,
    cameraIntent,
    visualStyle,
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
    // Visual modalities must alternate with the narration (contrast rule).
    const visuals = [
      { ...visualScene('sc1', 'extreme wide establishing shot', 'cinematic'), visualType: 'stock-video' as const },
      { ...visualScene('sc2', 'close-up on the subject', 'cinematic'), visualType: 'subject-close-up' as const },
      { ...visualScene('sc3', 'macro detail of the mechanism', 'educational'), visualType: 'macro-footage' as const },
    ];
    const timeline = buildTimelinePlan({
      channel: CHANNEL,
      script: script(),
      scenePlan: scenePlan(shots),
      visualPlan: visualPlan(visuals),
    });
    expect(timeline.validation.passed).toBe(true);

    const editPlan = buildEditPlan({
      channel: CHANNEL,
      script: script(),
      creativeBlueprint: blueprint(),
      scenePlan: scenePlan(shots),
      visualPlan: visualPlan(visuals),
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
    console.log('REVIEW_DEBUG', JSON.stringify(editPlan.review.issues.map((i) => ({ s: i.severity, m: i.metric, d: i.detail.slice(0, 100) }))));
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
      visualPlan: visualPlan(shots.map((shot, i) => visualScene(shot.id, i % 2 === 0 ? 'extreme wide establishing shot' : 'close-up on the subject', 'cinematic'))),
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

    // Decisions are region-based: the edit vocabulary never names a provider
    // asset. The editorial BEAT layer (added in the professional editor
    // phase) is where asset identity legitimately lives.
    const serialized = JSON.stringify(editPlan.decisions).toLowerCase();
    expect(serialized).not.toContain('pexels');

    // The editorial beat layer carries the full shot design: every narration
    // beat gets an asset, a shot type, a transition with reason, music state
    // and a source trace. No scene exists merely to fill the screen.
    expect(editPlan.beats.length).toBeGreaterThan(0);
    for (const beat of editPlan.beats) {
      expect(beat.assetRef.length).toBeGreaterThan(0);
      expect(beat.shotType.length).toBeGreaterThan(0);
      expect(beat.transitionReason.length).toBeGreaterThan(0);
      expect(beat.storyPurpose.length).toBeGreaterThan(0);
      expect(beat.sourceTrace).toContain('timeline:');
      expect(beat.narrationEndMs).toBeGreaterThan(beat.narrationStartMs);
    }
    // The boredom detector and the opening alignment check both ran and are
    // auditable inside the plan.
    expect(editPlan.boredomMetrics.visualVariety).toBeGreaterThanOrEqual(0);
    expect(editPlan.openingAlignment.checked).toBe(true);
  });

  it('normalizes 0-1 visual-plan scores for the opening alignment floor', () => {
    // Regression: the opening check compares narrationMatch against a 5/10
    // floor. Scores may arrive on the 0-1 convenience scale (0.8) or the 0-10
    // contract scale (8). A 0-1 score of 0.8 must PASS, not fail as 0.8/10.
    const shots = [
      sceneShot('sc1', { narrativePurpose: 'establish', cameraLanguage: 'wide-shot', expectedMotion: 'slow drift', visualGoal: 'wide open ocean with a shark gliding in the distance' }),
      sceneShot('sc2', { narrativePurpose: 'hook', cameraLanguage: 'push-in', expectedMotion: 'push-in', visualGoal: 'close on the shark, the ancient predator' }),
    ];
    const visualScenes = shots.map((shot, i) => ({
      ...visualScene(shot.id),
      selectedAssets: [{
        asset: { provider: 'pexels', providerItemId: `a${i}`, kind: 'video', url: `https://example.com/${i}.mp4`, license: 'free', score: 8, tags: [], durationMs: 5000 },
        query: 'shark ocean',
        source: 'stock',
        score: { overall: 8, narrationMatch: 0.8, semanticRelevance: 0.8, narrationAlignment: 0.8, storyImportance: 0.8, novelty: 0.8, temporalFit: 0.8, visualQuality: 0.8, authenticity: 0.8, motionQuality: 0.8, emotionalFit: 0.8, technicalQuality: 0.8, licenseConfidence: 0.8, providerConfidence: 0.8, generationCost: 1 },
        rationale: 'test',
      }],
    })) as VisualPlan['scenes'];
    const timeline = buildTimelinePlan({
      channel: CHANNEL,
      script: script(),
      scenePlan: scenePlan(shots),
      visualPlan: visualPlan(visualScenes),
    });
    const editPlan = buildEditPlan({
      channel: CHANNEL,
      script: script(),
      creativeBlueprint: blueprint(),
      scenePlan: scenePlan(shots),
      visualPlan: visualPlan(visualScenes),
      timelinePlan: timeline,
    });
    // 0.8 on the 0-1 scale normalizes to 8/10 — above the 5/10 opening floor.
    expect(editPlan.openingAlignment.checked).toBe(true);
    expect(editPlan.openingAlignment.passed).toBe(true);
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
