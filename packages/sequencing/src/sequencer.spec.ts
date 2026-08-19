import { describe, expect, it } from 'vitest';
import type {
  CandidateAsset,
  ChannelConfig,
  MediaItem,
  ScenePlan,
  SceneShot,
  TimelinePlan,
  VisualPlan,
} from '@cineflow/shared';
import { buildSequence, PRE_ROLL_MS, POST_ROLL_MS, SILENCE_GAP_MS, FINAL_FADE_MS } from './sequencer.js';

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

function mediaItem(providerItemId: string, kind: MediaItem['kind'], durationMs?: number): MediaItem {
  return {
    provider: 'pexels',
    providerItemId,
    kind,
    url: `https://example.com/${providerItemId}.mp4`,
    license: 'free',
    score: 8,
    tags: [],
    durationMs,
  };
}

function candidate(providerItemId: string, kind: MediaItem['kind'], durationMs?: number): CandidateAsset {
  return {
    asset: mediaItem(providerItemId, kind, durationMs),
    query: 'ocean',
    source: 'stock',
    score: {
      overall: 8,
      narrationMatch: 8, semanticRelevance: 8, narrationAlignment: 8, storyImportance: 8, novelty: 8, temporalFit: 8,
      visualQuality: 8,
      authenticity: 8,
      motionQuality: 8,
      emotionalFit: 8,
      technicalQuality: 8,
      licenseConfidence: 8,
      providerConfidence: 8,
      generationCost: 10,
    },
    rationale: 'fits',
  };
}

function visualScene(id: string, overrides: Partial<VisualPlan['scenes'][number]> = {}): VisualPlan['scenes'][number] {
  return {
    sceneId: id,
    cameraIntent: 'slow push in',
    visualStyle: 'documentary',
    motionNotes: 'steady',
    expectedDurationSec: 10,
    transition: 'hard-cut',
    graphicOpportunities: [],
    selectedAssets: [candidate(`asset-${id}`, 'video', 8000)],
    alternativeAssets: [],
    fallbackAssets: [],
    licenseMetadata: [
      { license: 'free', commercialUse: true, attributionRequired: false, aiGenerationAllowed: true, verified: true },
    ],
    generationDecisions: [],
    confidence: 0.9,
    ...overrides,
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

function visualPlan(scenes: VisualPlan['scenes']): VisualPlan {
  return {
    schemaVersion: '1.0.0',
    scriptId: 'script-1',
    scenes,
    visualMemory: { assetUses: {}, maxUsesPerAsset: 3 },
    overallConfidence: 0.9,
  };
}

describe('buildSequence', () => {
  it('orders clips by scene order with contiguous hard cuts after pre-roll', () => {
    const plan = buildSequence({
      channel: CHANNEL,
      scenePlan: scenePlan([sceneShot('sc1'), sceneShot('sc2'), sceneShot('sc3')]),
      visualPlan: visualPlan([visualScene('sc1'), visualScene('sc2'), visualScene('sc3')]),
    });
    expect(plan.clips.map((clip) => clip.sceneId)).toEqual(['sc1', 'sc2', 'sc3']);
    expect(plan.clips[0]!.startMs).toBe(PRE_ROLL_MS);
    expect(plan.clips[1]!.startMs).toBe(plan.clips[0]!.endMs);
    expect(plan.clips[2]!.startMs).toBe(plan.clips[1]!.endMs);
    expect(plan.clips[0]!.transitionIn).toBeNull();
    expect(plan.clips[1]!.transitionIn?.type).toBe('hard-cut');
  });

  it('uses timing point durations when present', () => {
    const scenes = [sceneShot('sc1'), sceneShot('sc2')];
    const plan = scenePlan(scenes);
    plan.timing = [
      { sceneId: 'sc1', durationSec: 4, attentionCurve: 'rise' },
      { sceneId: 'sc2', durationSec: 6, attentionCurve: 'settle' },
    ];
    const sequence = buildSequence({ channel: CHANNEL, scenePlan: plan, visualPlan: visualPlan([visualScene('sc1'), visualScene('sc2')]) });
    expect(sequence.clips[0]!.durationMs).toBe(4000);
    expect(sequence.clips[1]!.durationMs).toBe(6000);
  });

  it('overlaps incoming clips for cross-dissolve transitions', () => {
    const scenes = [sceneShot('sc1'), sceneShot('sc2', { transitionStyle: 'cross-dissolve' })];
    const plan = scenePlan(scenes);
    const sequence = buildSequence({ channel: CHANNEL, scenePlan: plan, visualPlan: visualPlan([visualScene('sc1'), visualScene('sc2', { transition: 'cross-dissolve' })]) });
    expect(sequence.clips[1]!.startMs).toBe(sequence.clips[0]!.endMs - 600);
    const transition = sequence.transitions[0]!;
    expect(transition.type).toBe('cross-dissolve');
    expect(transition.overlapMs).toBe(600);
    expect(transition.boundaryMs).toBe(sequence.clips[0]!.endMs);
  });

  it('inserts a gap region before silence-opportunity scenes', () => {
    const scenes = [sceneShot('sc1'), sceneShot('sc2', { silenceOpportunity: true })];
    const sequence = buildSequence({ channel: CHANNEL, scenePlan: scenePlan(scenes), visualPlan: visualPlan([visualScene('sc1'), visualScene('sc2')]) });
    const gap = sequence.regions.find((region) => region.kind === 'gap');
    expect(gap).toBeDefined();
    expect(gap!.startMs).toBe(sequence.clips[0]!.endMs);
    expect(gap!.endMs).toBe(sequence.clips[1]!.startMs);
    expect(sequence.clips[1]!.gapBeforeMs).toBe(SILENCE_GAP_MS);
  });

  it('marks image scenes as holds and short videos as freezes', () => {
    const imageScene = sceneShot('sc-img', { requiredVisualType: 'stock-image' });
    const videoScene = sceneShot('sc-vid');
    const sequence = buildSequence({
      channel: CHANNEL,
      scenePlan: scenePlan([imageScene, videoScene]),
      visualPlan: visualPlan([
        visualScene('sc-img', { selectedAssets: [candidate('img-1', 'image')] }),
        visualScene('sc-vid', { selectedAssets: [candidate('vid-1', 'video', 3000)] }),
      ]),
    });
    const imageClip = sequence.clips.find((clip) => clip.sceneId === 'sc-img')!;
    expect(imageClip.kind).toBe('image');
    expect(imageClip.holdMs).toBe(imageClip.durationMs);
    expect(sequence.regions.some((region) => region.kind === 'hold' && region.sceneId === 'sc-img')).toBe(true);

    const videoClip = sequence.clips.find((clip) => clip.sceneId === 'sc-vid')!;
    expect(videoClip.kind).toBe('video');
    expect(videoClip.freezeFrame).toBe(true);
    expect(videoClip.holdMs).toBe(7000);
    expect(sequence.regions.some((region) => region.kind === 'freeze' && region.sceneId === 'sc-vid')).toBe(true);
  });

  it('creates pre-roll and post-roll regions and anchors', () => {
    const sequence = buildSequence({
      channel: CHANNEL,
      scenePlan: scenePlan([sceneShot('sc1')]),
      visualPlan: visualPlan([visualScene('sc1')]),
    });
    expect(sequence.regions.some((region) => region.kind === 'pre-roll' && region.startMs === 0)).toBe(true);
    const postRoll = sequence.regions.find((region) => region.kind === 'post-roll')!;
    expect(postRoll.endMs).toBe(sequence.totalDurationMs);
    expect(sequence.anchors.some((anchor) => anchor.kind === 'pre-roll')).toBe(true);
    expect(sequence.anchors.some((anchor) => anchor.kind === 'post-roll')).toBe(true);
  });

  it('anchors chapter starts when narrationRef changes', () => {
    const scenes = [sceneShot('sc1', { narrationRef: 'chapter-1' }), sceneShot('sc2', { narrationRef: 'chapter-2' })];
    const sequence = buildSequence({ channel: CHANNEL, scenePlan: scenePlan(scenes), visualPlan: visualPlan([visualScene('sc1'), visualScene('sc2')]) });
    const chapter = sequence.anchors.find((anchor) => anchor.kind === 'chapter-start');
    expect(chapter).toBeDefined();
    expect(chapter!.sceneId).toBe('sc2');
    expect(chapter!.atMs).toBe(sequence.clips[1]!.startMs);
  });

  it('places retention-event anchors on the configured cadence', () => {
    const scenes = [sceneShot('sc1'), sceneShot('sc2'), sceneShot('sc3')];
    const sequence = buildSequence({ channel: CHANNEL, scenePlan: scenePlan(scenes), visualPlan: visualPlan([visualScene('sc1'), visualScene('sc2'), visualScene('sc3')]) });
    const retention = sequence.anchors.filter((anchor) => anchor.kind === 'retention-event');
    expect(retention.length).toBeGreaterThanOrEqual(2);
    for (const anchor of retention) {
      expect(anchor.atMs).toBeGreaterThanOrEqual(15000);
      expect(anchor.sceneId).toBeDefined();
    }
  });

  it('carries asset refs from the visual plan onto scene regions', () => {
    const sequence = buildSequence({
      channel: CHANNEL,
      scenePlan: scenePlan([sceneShot('sc1')]),
      visualPlan: visualPlan([visualScene('sc1')]),
    });
    const region = sequence.regions.find((r) => r.kind === 'scene' && r.sceneId === 'sc1')!;
    expect(region.assetRefs).toEqual(['pexels:asset-sc1']);
  });

  it('computes total duration as last scene end plus post-roll', () => {
    const sequence = buildSequence({
      channel: CHANNEL,
      scenePlan: scenePlan([sceneShot('sc1')]),
      visualPlan: visualPlan([visualScene('sc1')]),
    });
    expect(sequence.totalDurationMs).toBe(sequence.clips[0]!.endMs + POST_ROLL_MS);
    expect(sequence.clips[0]!.transitionOut).toEqual({ type: 'fade', durationMs: FINAL_FADE_MS });
  });

  it('flags scenes without assets with empty assetRefs', () => {
    const plan = scenePlan([sceneShot('sc1')]);
    const visual = visualPlan([visualScene('sc1')]);
    visual.scenes[0]!.selectedAssets = [] as never;
    const sequence = buildSequence({ channel: CHANNEL, scenePlan: plan, visualPlan: visual });
    const region = sequence.regions.find((r) => r.kind === 'scene' && r.sceneId === 'sc1')!;
    expect(region.assetRefs).toEqual([]);
  });

  it('produces a plan that validates against the shared TimelinePlan region contract', () => {
    const sequence = buildSequence({
      channel: CHANNEL,
      scenePlan: scenePlan([sceneShot('sc1')]),
      visualPlan: visualPlan([visualScene('sc1')]),
    });
    for (const region of sequence.regions) {
      expect(region.endMs).toBeGreaterThan(region.startMs);
    }
    expect(sequence.regions[0]!.startMs).toBe(0);
  });
});

// keep the TimelinePlan type referenced so contract drift fails loudly
export type _ContractProbe = TimelinePlan['regions'][number]['kind'];
