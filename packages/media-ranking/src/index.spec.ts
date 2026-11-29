import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  channelConfigSchema,
  creativeBlueprintSchema,
  sceneShotSchema,
  visualDirectiveSchema,
  type CreativeBlueprint,
  type MediaItem,
  type SceneShot,
  type VisualDirective,
} from '@cineflow/shared';
import {
  SCORE_WEIGHTS,
  assetKey,
  buildCandidate,
  dedupeCandidates,
  findNearDuplicates,
  rankCandidates,
  scoreCandidate,
  significantWords,
} from './index.js';

export function makeChannel() {
  const raw = readFileSync(new URL('../../../configs/channels/documentary-deep-currents.json', import.meta.url), 'utf8');
  return channelConfigSchema.parse(JSON.parse(raw));
}

export function makeBlueprint(): CreativeBlueprint {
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
    chapterEnergy: [
      { chapterId: 'chapter-1', mode: 'steady', energy: 0.6, sentenceLength: 'medium', density: 0.5 },
    ],
    revealPlan: {
      questions: ['what lives down there'],
      mysteries: [],
      delayedReveals: [],
      payoffs: [],
      conflict: [],
      resolution: '',
    },
    transitionPlan: [{ fromChapterId: 'chapter-1', toChapterId: 'chapter-1', style: 'cut' }],
    musicDirection: 'ambient drones, slow pulse',
    silencePlan: [],
    visualDensityTargets: [{ chapterId: 'chapter-1', density: 0.5 }],
    audienceJourney: ['curious', 'awe', 'reflection'],
    creativeConfidence: 0.8,
  });
}

export function makeScene(overrides: Partial<SceneShot> = {}): SceneShot {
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

export function makeDirective(overrides: Partial<VisualDirective> = {}): VisualDirective {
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

export function makeItem(overrides: Partial<MediaItem> = {}): MediaItem {
  return {
    provider: 'pexels',
    providerItemId: 'vid-1',
    kind: 'video',
    url: `https://example.com/${overrides.providerItemId ?? 'vid-1'}.mp4`,
    downloadUrl: `https://example.com/${overrides.providerItemId ?? 'vid-1'}.mp4`,
    license: 'free',
    width: 1920,
    height: 1080,
    durationMs: 12000,
    tags: ['trench', 'deep ocean', 'plankton'],
    score: 8,
    ...overrides,
  };
}

describe('significantWords', () => {
  it('strips stopwords and short tokens', () => {
    expect(significantWords('Show the deep ocean trench with plankton')).toEqual(['deep', 'ocean', 'trench', 'plankton']);
  });
});

describe('scoreCandidate', () => {
  const channel = makeChannel();
  const blueprint = makeBlueprint();
  const scene = makeScene();
  const directive = makeDirective();

  it('produces a valid ten-axis score with overall in range', () => {
    const score = scoreCandidate(makeItem(), scene, directive, blueprint, channel);
    expect(score.overall).toBeGreaterThan(0);
    expect(score.overall).toBeLessThanOrEqual(10);
    for (const axis of Object.keys(SCORE_WEIGHTS)) {
      expect(score[axis as keyof typeof score]).toBeGreaterThanOrEqual(0);
      expect(score[axis as keyof typeof score]).toBeLessThanOrEqual(10);
    }
  });

  it('is deterministic', () => {
    const a = scoreCandidate(makeItem(), scene, directive, blueprint, channel);
    const b = scoreCandidate(makeItem(), scene, directive, blueprint, channel);
    expect(a).toEqual(b);
  });

  it('rewards tag overlap with the scene subject', () => {
    const matching = scoreCandidate(makeItem({ tags: ['trench', 'deep ocean'] }), scene, directive, blueprint, channel);
    const unrelated = scoreCandidate(makeItem({ tags: ['pasta', 'kitchen'] }), scene, directive, blueprint, channel);
    expect(matching.narrationMatch).toBeGreaterThan(unrelated.narrationMatch);
    expect(matching.overall).toBeGreaterThan(unrelated.overall);
  });

  it('demands authenticity for historical scenes', () => {
    const historical = makeScene({ historicalPeriod: 'Roman era' });
    const periodTagged = scoreCandidate(makeItem({ tags: ['roman', 'ruins'] }), historical, directive, blueprint, channel);
    const modern = scoreCandidate(makeItem({ tags: ['skyscraper', 'city'] }), historical, directive, blueprint, channel);
    expect(periodTagged.authenticity).toBeGreaterThan(modern.authenticity);
  });

  it('scores video motion by duration sweet spot', () => {
    const tooShort = scoreCandidate(makeItem({ kind: 'video', durationMs: 400 }), scene, directive, blueprint, channel);
    const sweet = scoreCandidate(makeItem({ kind: 'video', durationMs: 12000 }), scene, directive, blueprint, channel);
    expect(sweet.motionQuality).toBeGreaterThan(tooShort.motionQuality);
  });

  it('penalizes AI generation cost', () => {
    const stock = scoreCandidate(makeItem(), scene, directive, blueprint, channel, 'stock');
    const ai = scoreCandidate(makeItem({ provider: 'fal' }), scene, directive, blueprint, channel, 'ai');
    expect(stock.generationCost).toBeGreaterThan(ai.generationCost);
  });

  it('prefers landscape for a youtube channel', () => {
    const landscape = scoreCandidate(makeItem({ width: 1920, height: 1080 }), scene, directive, blueprint, channel);
    const portrait = scoreCandidate(makeItem({ width: 1080, height: 1920 }), scene, directive, blueprint, channel);
    expect(landscape.technicalQuality).toBeGreaterThan(portrait.technicalQuality);
  });

  it('uses the blueprint emotion vocabulary for emotional fit', () => {
    const matched = scoreCandidate(makeItem({ tags: ['awe', 'trench'] }), scene, directive, blueprint, channel);
    const flat = scoreCandidate(makeItem({ tags: ['boring', 'trench'] }), scene, directive, blueprint, channel);
    expect(matched.emotionalFit).toBeGreaterThan(flat.emotionalFit);
  });
});

describe('dedupeCandidates', () => {
  it('removes duplicates by provider id and by url', () => {
    const items = [
      makeItem(),
      makeItem(),
      makeItem({ providerItemId: 'vid-2', url: 'https://example.com/vid-1.mp4', downloadUrl: 'https://example.com/vid-1.mp4' }),
      makeItem({ providerItemId: 'vid-3', url: 'https://example.com/vid-3.mp4' }),
    ];
    const unique = dedupeCandidates(items);
    expect(unique).toHaveLength(2);
  });
});

describe('findNearDuplicates', () => {
  it('flags same-provider clips with overlapping tags', () => {
    const a = makeItem({ tags: ['trench', 'deep ocean', 'plankton', 'night', 'depth', 'glow'] });
    const b = makeItem({ providerItemId: 'vid-2', tags: ['trench', 'deep ocean', 'plankton', 'night', 'depth', 'dark'] });
    const c = makeItem({ providerItemId: 'vid-3', tags: ['pasta', 'kitchen', 'cooking'] });
    const pairs = findNearDuplicates([a, b, c]);
    expect(pairs).toHaveLength(1);
    expect(pairs[0]).toMatchObject({ a: 'pexels:vid-1', b: 'pexels:vid-2' });
  });

  it('ignores cross-provider clips', () => {
    const a = makeItem({ tags: ['trench', 'deep ocean', 'plankton', 'night'] });
    const b = makeItem({ provider: 'pixabay', providerItemId: 'vid-2', tags: ['trench', 'deep ocean', 'plankton', 'dark'] });
    expect(findNearDuplicates([a, b])).toHaveLength(0);
  });
});

describe('rankCandidates and buildCandidate', () => {
  const channel = makeChannel();
  const blueprint = makeBlueprint();
  const scene = makeScene();
  const directive = makeDirective();

  it('ranks by overall descending', () => {
    const candidates = [
      buildCandidate(makeItem({ tags: ['unrelated', 'kitchen'] }), 'q', 'stock', scene, directive, blueprint, channel),
      buildCandidate(makeItem(), 'q', 'stock', scene, directive, blueprint, channel),
    ];
    const ranked = rankCandidates(candidates);
    expect(ranked[0]!.score.overall).toBeGreaterThan(ranked[1]!.score.overall);
  });

  it('keeps ranks stable for equal scores', () => {
    const candidates = [
      buildCandidate(makeItem(), 'q', 'stock', scene, directive, blueprint, channel),
      buildCandidate(makeItem(), 'q', 'stock', scene, directive, blueprint, channel),
    ];
    const ranked = rankCandidates(candidates);
    expect(ranked).toHaveLength(2);
  });

  it('builds a candidate with a rationale', () => {
    const candidate = buildCandidate(makeItem(), 'deep ocean trench', 'stock', scene, directive, blueprint, channel);
    expect(candidate.rationale.length).toBeGreaterThan(10);
    expect(candidate.query).toBe('deep ocean trench');
    expect(candidate.source).toBe('stock');
  });

  it('derives a stable asset key', () => {
    expect(assetKey(makeItem())).toBe('pexels:vid-1');
  });
});

describe('editorial regression: relevance axes and generic visuals', () => {
  const channel = makeChannel();
  const blueprint = makeBlueprint();
  const directive = makeDirective();

  it('REGRESSION #8: every scored candidate carries all five relevance axes; none may be null or unknown', () => {
    const scene = makeScene();
    const score = scoreCandidate(makeItem(), scene, directive, blueprint, channel);
    for (const axis of ['semanticRelevance', 'narrationAlignment', 'storyImportance', 'novelty', 'temporalFit'] as const) {
      expect(score[axis]).toBeTypeOf('number');
      expect(Number.isFinite(score[axis])).toBe(true);
      expect(score[axis]).toBeGreaterThanOrEqual(0);
      expect(score[axis]).toBeLessThanOrEqual(10);
    }
  });

  it('REGRESSION #3: generic topic relevance must not auto-pass semantic alignment for a specific narration', () => {
    // A specific narration beat: a great white shark breaching to hunt a seal.
    const specific = makeScene({
      visualGoal: 'a great white shark breaching to hunt a seal',
      primarySubject: 'great white shark',
      secondarySubject: 'seal',
      location: 'open ocean surface',
      action: 'breaching',
    });
    // Generic asset: only proves the broad topic ("ocean"), not the beat.
    const generic = scoreCandidate(makeItem({ tags: ['ocean', 'blue', 'waves'] }), specific, directive, blueprint, channel);
    // Subject-specific asset: matches the actual narration.
    const specificAsset = scoreCandidate(makeItem({ tags: ['great white shark', 'breach', 'seal'] }), specific, directive, blueprint, channel);
    expect(generic.semanticRelevance).toBeLessThan(specificAsset.semanticRelevance);
    expect(generic.narrationAlignment).toBeLessThan(specificAsset.narrationAlignment);
    // The generic asset must stay below the semantic alignment floor that a
    // director would treat as "on-subject" (a floor of 7/10).
    expect(generic.semanticRelevance).toBeLessThan(7);
    expect(generic.narrationAlignment).toBeLessThan(7);
  });
});
