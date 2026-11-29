import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildCandidate } from '@cineflow/media-ranking';
import {
  channelConfigSchema,
  creativeBlueprintSchema,
  sceneShotSchema,
  visualDirectiveSchema,
  type CandidateAsset,
  type CreativeBlueprint,
  type MediaItem,
  type SceneShot,
  type VisualDirective,
} from '@cineflow/shared';
import { recordUses, requiredAssetCount, selectShots } from './index.js';

function makeChannel() {
  const raw = readFileSync(new URL('../../../configs/channels/documentary-deep-currents.json', import.meta.url), 'utf8');
  return channelConfigSchema.parse(JSON.parse(raw));
}

function makeBlueprint(): CreativeBlueprint {
  return creativeBlueprintSchema.parse({
    schemaVersion: '1.0.0',
    scriptId: 'deep-ocean-trench',
    openingEmotion: 'curiosity',
    primaryEmotion: 'awe',
    secondaryEmotion: 'mystery',
    endingEmotion: 'reflection',
    narrativeArc: ['curiosity', 'escalation', 'reveal', 'reflection'],
    emotionTimeline: [
      {
        chapterId: 'chapter-1',
        primary: 'curiosity',
        secondary: 'mystery',
        energy: 0.6,
        intensity: 0.5,
        viewerExpectation: 'what lives down there',
        transitionEmotion: 'awe',
      },
    ],
    chapterEnergy: [{ chapterId: 'chapter-1', mode: 'steady', energy: 0.6, sentenceLength: 'medium', density: 0.5 }],
    revealPlan: {
      questions: [],
      mysteries: [],
      delayedReveals: [],
      payoffs: [],
      conflict: [],
      resolution: '',
    },
    transitionPlan: [{ fromChapterId: 'chapter-1', toChapterId: 'chapter-1', style: 'cut' }],
    musicDirection: 'ambient',
    silencePlan: [],
    visualDensityTargets: [{ chapterId: 'chapter-1', density: 0.5 }],
    audienceJourney: ['curious'],
    creativeConfidence: 0.8,
  });
}

function makeScene(overrides: Partial<SceneShot> = {}): SceneShot {
  return sceneShotSchema.parse({
    id: 'scene-1',
    narrationRef: 'chapter-1:para-0',
    startTimeSec: 0,
    endTimeSec: 12,
    estimatedDurationSec: 12,
    narrativePurpose: 'establish the trench',
    viewerObjective: 'feel the scale',
    emotion: 'curiosity',
    energy: 0.7,
    revealStage: 'setup',
    visualGoal: 'show the deep ocean trench',
    primarySubject: 'trench',
    secondarySubject: 'plankton',
    action: 'slow push over the trench wall',
    location: 'deep ocean',
    historicalPeriod: '',
    timeOfDay: 'night',
    requiredVisualType: 'stock-video',
    visualComplexity: 0.6,
    expectedMotion: 'slow push',
    cameraLanguage: 'push-in',
    transitionStyle: 'fade',
    soundPriority: 'medium',
    musicIntensity: 0.5,
    silenceOpportunity: false,
    graphicOpportunity: false,
    expectedVisualDensity: 0.5,
    sceneConfidence: 0.8,
    ...overrides,
  });
}

function makeDirective(overrides: Partial<VisualDirective> = {}): VisualDirective {
  return visualDirectiveSchema.parse({
    sceneId: 'scene-1',
    narrationRef: 'chapter-1:para-0',
    emotion: 'curiosity',
    camera: 'push-in',
    cameraIntent: 'push-in with a slow push over the trench wall',
    visualStyle: 'atmospheric',
    durationSec: 12,
    transition: 'fade',
    assetQueries: ['deep ocean trench'],
    music: 'ambient',
    ambient: [],
    reasoning: {
      primaryVisualObjective: 'establish',
      supportingVisuals: ['bioluminescent plankton'],
      motionIntent: 'slow push over the subject',
      historicalAuthenticity: 0.2,
      expectedRealism: 1,
      animationOpportunity: false,
      diagramOpportunity: false,
      mapOpportunity: false,
      infographicOpportunity: false,
      coverage: 'macro',
      requiredBroll: ['plankton bloom'],
      expectedEmotionalImpact: 'awe at the scale of the trench',
    },
    motionNotes: 'slow push, subject centered',
    graphicOpportunities: ['location label'],
    ...overrides,
  });
}

function makeItem(overrides: Partial<MediaItem> = {}): MediaItem {
  return {
    provider: 'pexels',
    providerItemId: 'vid-1',
    kind: 'video',
    url: 'https://example.com/vid-1.mp4',
    downloadUrl: 'https://example.com/vid-1.mp4',
    license: 'free',
    width: 1920,
    height: 1080,
    durationMs: 12000,
    tags: ['trench', 'deep ocean', 'plankton'],
    score: 8,
    ...overrides,
  };
}

function pool(scene: SceneShot, directive: VisualDirective): CandidateAsset[] {
  const channel = makeChannel();
  const blueprint = makeBlueprint();
  return [
    buildCandidate(makeItem(), 'q', 'stock', scene, directive, blueprint, channel),
    buildCandidate(makeItem({ providerItemId: 'vid-2', tags: ['plankton', 'glow'] }), 'q', 'stock', scene, directive, blueprint, channel),
    buildCandidate(makeItem({ provider: 'pixabay', providerItemId: 'vid-3' }), 'q', 'stock', scene, directive, blueprint, channel),
    buildCandidate(makeItem({ provider: 'unsplash', providerItemId: 'img-1', kind: 'image', width: 1920, height: 1080 }), 'q', 'stock', scene, directive, blueprint, channel),
  ];
}

describe('requiredAssetCount', () => {
  it('counts the main visual plus b-roll items', () => {
    expect(requiredAssetCount(makeScene(), makeDirective())).toBe(2);
    expect(requiredAssetCount(makeScene(), makeDirective({ reasoning: { ...makeDirective().reasoning, requiredBroll: [] } }))).toBe(1);
  });
});

describe('selectShots', () => {
  const scene = makeScene();
  const directive = makeDirective();
  const memory = { assetUses: {}, maxUsesPerAsset: 3 };

  it('picks the best candidates up to the required count', () => {
    const selection = selectShots(scene, directive, pool(scene, directive), memory, makeChannel());
    expect(selection.selected.length).toBeGreaterThanOrEqual(1);
    expect(selection.coverageRatio).toBeLessThanOrEqual(1);
    expect(selection.sufficient).toBe(true);
    expect(selection.notes).toContain('covered');
  });

  it('diversifies providers within a scene', () => {
    const selection = selectShots(scene, directive, pool(scene, directive), memory, makeChannel());
    const providers = new Set(selection.selected.map((c) => c.asset.provider));
    expect(providers.size).toBe(selection.selected.length);
  });

  it('skips assets already used up to the limit', () => {
    const overused = { assetUses: { 'pexels:vid-1': 3 }, maxUsesPerAsset: 3 };
    const selection = selectShots(scene, directive, pool(scene, directive), overused, makeChannel());
    expect(selection.selected.some((c) => c.asset.providerItemId === 'vid-1')).toBe(false);
  });

  it('keeps alternatives and fallbacks separate', () => {
    const selection = selectShots(scene, directive, pool(scene, directive), memory, makeChannel());
    const selectedKeys = new Set(selection.selected.map((c) => `${c.asset.provider}:${c.asset.providerItemId}`));
    for (const alternative of selection.alternatives) {
      expect(selectedKeys.has(`${alternative.asset.provider}:${alternative.asset.providerItemId}`)).toBe(false);
    }
  });

  it('reports insufficient coverage when the pool is thin', () => {
    const thin = [buildCandidate(makeItem(), 'q', 'stock', scene, directive, makeBlueprint(), makeChannel())];
    const selection = selectShots(makeScene(), makeDirective({ reasoning: { ...directive.reasoning, requiredBroll: ['a', 'b'] } }), thin, memory, makeChannel());
    expect(selection.sufficient).toBe(false);
    expect(selection.coverageRatio).toBeLessThan(0.6);
  });

  it('never leaves a scene empty: last resort picks the top candidate', () => {
    const overused = { assetUses: { 'pexels:vid-1': 3, 'pexels:vid-2': 3, 'pixabay:vid-3': 3, 'unsplash:img-1': 3 }, maxUsesPerAsset: 3 };
    const selection = selectShots(scene, directive, pool(scene, directive), overused, makeChannel());
    expect(selection.selected).toHaveLength(1);
    expect(selection.sufficient).toBe(false);
  });

  it('respects a custom min coverage', () => {
    const thin = [buildCandidate(makeItem(), 'q', 'stock', scene, directive, makeBlueprint(), makeChannel())];
    const selection = selectShots(makeScene(), makeDirective({ reasoning: { ...directive.reasoning, requiredBroll: ['a'] } }), thin, memory, makeChannel(), { minCoverage: 0.5 });
    expect(selection.coverageRatio).toBe(0.5);
    expect(selection.sufficient).toBe(true);
  });
});

describe('recordUses', () => {
  it('increments use counts without mutating the input', () => {
    const memory = { assetUses: {}, maxUsesPerAsset: 3 };
    const scene = makeScene();
    const directive = makeDirective();
    const selection = selectShots(scene, directive, pool(scene, directive), memory, makeChannel());
    const next = recordUses(memory, selection.selected);
    expect(memory.assetUses).toEqual({});
    expect(Object.values(next.assetUses).reduce((a, b) => a + b, 0)).toBe(selection.selected.length);
  });
});
