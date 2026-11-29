import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { CacheManager } from '@cineflow/cache';
import { MediaSearchCache } from '@cineflow/media-cache';
import {
  assetCollectionInputSchema,
  channelConfigSchema,
  creativeBlueprintSchema,
  researchReportSchema,
  scenePlanSchema,
  sceneShotSchema,
  scriptReportSchema,
  visualDirectionOutputSchema,
  visualPlanSchema,
  type AssetCollectionInput,
  type CreativeBlueprint,
  type MediaItem,
  type ScenePlan,
  type SceneShot,
  type ScriptReport,
  type VisualDirectionOutput,
} from '@cineflow/shared';
import { collectSceneAssets, planAssets, type AssetDependencies } from './index.js';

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
    revealPlan: { questions: [], mysteries: [], delayedReveals: [], payoffs: [], conflict: [], resolution: '' },
    transitionPlan: [{ fromChapterId: 'chapter-1', toChapterId: 'chapter-1', style: 'cut' }],
    musicDirection: 'ambient',
    silencePlan: [],
    visualDensityTargets: [{ chapterId: 'chapter-1', density: 0.5 }],
    audienceJourney: ['curious'],
    creativeConfidence: 0.8,
  });
}

function makeResearch() {
  return researchReportSchema.parse({
    schemaVersion: '1.0.0',
    topic: 'deep ocean trench',
    executiveSummary: 'the trench holds bioluminescent life',
    knowledgeGraph: {
      topic: 'deep ocean trench',
      entities: [{ id: 'ent-trench', name: 'trench', type: 'place' }],
      relationships: [],
    },
    timeline: [],
    importantFacts: [
      {
        id: 'claim-fact-0',
        statement: 'the trench is the deepest place on earth',
        importance: 9,
        entityIds: ['ent-trench'],
      },
    ],
    interestingFacts: [],
    viewerHooks: ['what lives down there'],
    visualOpportunities: [],
    suggestedChapters: [],
    suggestedStoryArc: [],
    questionsRaised: [],
    knowledgeGaps: [],
    citations: [
      { sourceId: 'source-1', url: 'https://example.org/survey', evidence: 'survey data', confidence: 0.9, extractedAt: '2026-08-03T00:00:00+00:00' },
    ],
    verdicts: [],
    quality: {
      coverage: 0.8,
      accuracy: 0.9,
      novelty: 0.7,
      sourceDiversity: 0.8,
      factConfidence: 0.9,
      visualRichness: 0.8,
      narrativePotential: 0.9,
      seoPotential: 0.7,
    },
    confidence: 0.8,
  });
}

function makeScript(): ScriptReport {
  return scriptReportSchema.parse({
    schemaVersion: '1.0.0',
    topic: 'deep ocean trench',
    title: 'The Deepest Place on Earth',
    alternativeTitles: ['Trench'],
    selectedHook: {
      id: 'hook-question',
      type: 'question',
      text: 'What lives in the trench?',
      curiosity: 0.9,
      novelty: 0.7,
      retention: 0.8,
      audienceFit: 0.8,
      overall: 0.82,
      sourceIds: ['claim-fact-0'],
    },
    hook: 'What lives in the trench?',
    estimatedDurationSec: 1200,
    wordCount: 2400,
    readingTimeSec: 960,
    narration: [
      {
        chapterId: 'ch-1',
        title: 'Opening',
        paragraphs: [{ text: 'The trench is the deepest place on earth.', sourceIds: ['claim-fact-0'], visualCues: ['trench wall'] }],
      },
    ],
    chapterBreakdown: [
      {
        id: 'ch-1',
        title: 'Opening',
        goal: 'hook the viewer',
        keyFacts: ['claim-fact-0'],
        visualOpportunities: ['trench wall'],
        narrationGoal: 'open with a strong question',
        emotionalObjective: 'curiosity',
        expectedDurationSec: 120,
        transition: 'From there we go deeper.',
      },
    ],
    storyBeats: [{ id: 'beat-1', type: 'opening', label: 'Opening', intent: 'grab attention', sourceIds: ['claim-fact-0'] }],
    visualCues: ['trench wall'],
    citationReferences: ['source-1'],
    transitionNotes: ['From there we go deeper.'],
    musicSuggestions: ['ambient strings'],
    emotionalCurve: [{ label: 'curiosity', intensity: 0.8 }],
    seoKeywords: ['trench', 'deep ocean'],
    thumbnailIdeas: ['trench wall at night'],
    confidence: 0.78,
  });
}

function sceneFixture(id: string, overrides: Partial<SceneShot> = {}): SceneShot {
  return sceneShotSchema.parse({
    id,
    narrationRef: 'chapter-1:para-0',
    startTimeSec: 0,
    endTimeSec: 12,
    estimatedDurationSec: 12,
    narrativePurpose: id === 'scene-1' ? 'establish the trench' : 'reveal the creatures',
    viewerObjective: 'feel the scale',
    emotion: id === 'scene-1' ? 'curiosity' : 'awe',
    energy: id === 'scene-1' ? 0.7 : 0.8,
    revealStage: id === 'scene-1' ? 'setup' : 'climax',
    visualGoal: id === 'scene-1' ? 'show the deep ocean trench' : 'reveal the bioluminescent plankton',
    primarySubject: id === 'scene-1' ? 'trench' : 'plankton',
    secondarySubject: id === 'scene-1' ? 'plankton' : '',
    action: id === 'scene-1' ? 'slow push over the trench wall' : 'close up on the glow',
    location: 'deep ocean',
    historicalPeriod: '',
    timeOfDay: 'night',
    requiredVisualType: 'stock-video',
    visualComplexity: 0.6,
    expectedMotion: id === 'scene-1' ? 'slow push' : 'slow drift',
    cameraLanguage: id === 'scene-1' ? 'push-in' : 'close-up',
    transitionStyle: 'fade',
    soundPriority: 'medium',
    musicIntensity: 0.5,
    silenceOpportunity: false,
    graphicOpportunity: id === 'scene-2',
    expectedVisualDensity: 0.5,
    sceneConfidence: 0.8,
    ...overrides,
  });
}

function makeScenePlan(): ScenePlan {
  return scenePlanSchema.parse({
    schemaVersion: '1.0.0',
    scriptId: 'deep-ocean-trench',
    scenes: [sceneFixture('scene-1'), sceneFixture('scene-2')],
    storyboard: [
      {
        sceneId: 'scene-1',
        purpose: 'establish the trench',
        visualDescription: 'slow push over the trench wall',
        cameraDirection: 'push-in',
        motionIntent: 'slow push',
        transition: 'fade',
        timing: '12s steady',
        expectedAssets: ['stock video of the trench'],
        graphicPlaceholders: ['location label'],
        audioNotes: 'ambient, music at 50%',
      },
    ],
    continuity: { violations: [], passed: true },
    timing: [
      { sceneId: 'scene-1', durationSec: 12, attentionCurve: 'rise' },
      { sceneId: 'scene-2', durationSec: 12, attentionCurve: 'peak' },
    ],
    totalDurationSec: 24,
    sceneConfidence: 0.8,
  });
}

function directiveFixture(sceneId: string, requiredBroll: string[] = ['plankton bloom']): VisualDirectionOutput['directives'][number] {
  return {
    sceneId,
    narrationRef: 'chapter-1:para-0',
    emotion: sceneId === 'scene-1' ? 'curiosity' : 'awe',
    camera: sceneId === 'scene-1' ? 'push-in' : 'close-up',
    cameraIntent: sceneId === 'scene-1' ? 'push-in with a slow push over the trench wall' : 'close-up drifting over the glow',
    visualStyle: 'atmospheric',
    durationSec: 12,
    transition: 'fade',
    assetQueries: sceneId === 'scene-1' ? ['deep ocean trench'] : ['bioluminescent plankton'],
    music: 'ambient',
    ambient: [],
    reasoning: {
      primaryVisualObjective: sceneId === 'scene-1' ? 'establish' : 'reveal',
      supportingVisuals: [],
      motionIntent: 'slow push over the subject',
      historicalAuthenticity: 0.2,
      expectedRealism: 1,
      animationOpportunity: false,
      diagramOpportunity: false,
      mapOpportunity: false,
      infographicOpportunity: false,
      coverage: 'macro',
      requiredBroll,
      expectedEmotionalImpact: 'awe',
    },
    motionNotes: 'slow push, subject centered',
    graphicOpportunities: ['location label'],
  };
}

function makeVisualDirection(): VisualDirectionOutput {
  return visualDirectionOutputSchema.parse({
    schemaVersion: '1.0.0',
    scriptId: 'deep-ocean-trench',
    directives: [directiveFixture('scene-1'), directiveFixture('scene-2')],
    visualMemory: { assetUses: {}, maxUsesPerAsset: 3 },
  });
}

function makeInput(scenePlan = makeScenePlan(), visualDirection = makeVisualDirection()): AssetCollectionInput {
  return assetCollectionInputSchema.parse({
    channel: makeChannel(),
    research: makeResearch(),
    script: makeScript(),
    creativeDirection: makeBlueprint(),
    scenePlan,
    visualDirection,
  });
}

function stockItem(id: string, tags: string[], overrides: Partial<MediaItem> = {}): MediaItem {
  return {
    provider: 'pexels',
    providerItemId: id,
    kind: 'video',
    url: `https://example.com/${id}.mp4`,
    downloadUrl: `https://example.com/${id}.mp4`,
    license: 'free',
    width: 1920,
    height: 1080,
    durationMs: 12000,
    tags,
    score: 8,
    ...overrides,
  };
}

const POOR_FIRST_PASS_QUERIES = ['deep ocean trench', 'bioluminescent plankton', 'plankton bloom deep ocean'];

function poorItem(id: string, provider: MediaItem['provider'] = 'pexels'): MediaItem {
  return stockItem(id, ['pasta', 'kitchen', 'nothing'], { provider, score: 4.5 });
}

/** Provider mock. Diverse pools per subject, with an optional poor first pass. */
function makeDeps(options: { poorFirstPass?: boolean } = {}): { deps: AssetDependencies; searchVideo: ReturnType<typeof vi.fn>; searchImages: ReturnType<typeof vi.fn>; generateImage: ReturnType<typeof vi.fn> } {
  const searchVideo = vi.fn(async (query: string) => {
    const q = query.toLowerCase();
    if (options.poorFirstPass && POOR_FIRST_PASS_QUERIES.includes(q)) {
      return [poorItem('vid-poor-1'), poorItem('vid-poor-2', 'pixabay')];
    }
    if (q.includes('macro')) {
      if (q.includes('trench')) {
        return [
          stockItem('vid-mt-1', ['trench', 'deep ocean', 'macro']),
          stockItem('vid-mt-2', ['trench', 'wall', 'macro'], { provider: 'pixabay' }),
        ];
      }
      return [
        stockItem('vid-mp-1', ['plankton', 'glow', 'macro']),
        stockItem('vid-mp-2', ['plankton', 'bloom', 'macro'], { provider: 'pixabay' }),
      ];
    }
    if (q.includes('plankton') || q.includes('glow')) {
      return [
        stockItem('vid-glow-1', ['plankton', 'glow', 'night']),
        stockItem('vid-glow-2', ['plankton', 'bloom', 'night'], { provider: 'pixabay' }),
      ];
    }
    return [
      stockItem('vid-trench-1', ['trench', 'deep ocean', 'night']),
      stockItem('vid-trench-2', ['trench', 'wall'], { provider: 'pixabay' }),
    ];
  });
  const searchImages = vi.fn(async () => []);
  const generateImage = vi.fn(async (_prompt: string) => stockItem('gen-1', ['plankton', 'glow'], { provider: 'fal', license: 'free' }));

  return {
    deps: {
      cache: new MediaSearchCache(new CacheManager().for('media')),
      searchVideo,
      searchImages,
      generateImage,
    },
    searchVideo,
    searchImages,
    generateImage,
  };
}

describe('planAssets', () => {
  it('produces a schema-valid VisualPlan with one documented decision per scene', async () => {
    const { deps } = makeDeps();
    const result = await planAssets(makeInput(), deps);
    expect(visualPlanSchema.safeParse(result.plan).success).toBe(true);
    expect(result.plan.scenes).toHaveLength(2);
    expect(result.plan.overallConfidence).toBeGreaterThan(0);
    expect(result.revisions).toBe(0);
    expect(result.review.passed).toBe(true);
    for (const scene of result.plan.scenes) {
      expect(scene.selectedAssets.length).toBeGreaterThan(0);
      expect(scene.licenseMetadata.length).toBeGreaterThanOrEqual(scene.selectedAssets.length);
      expect(scene.generationDecisions).toHaveLength(1);
      expect(scene.generationDecisions[0]!.generate).toBe(false);
      expect(scene.cameraIntent.length).toBeGreaterThan(0);
    }
  });

  it('records asset reuse in visual memory', async () => {
    const { deps } = makeDeps();
    const result = await planAssets(makeInput(), deps);
    const totalUses = Object.values(result.plan.visualMemory.assetUses).reduce((a, b) => a + b, 0);
    expect(totalUses).toBe(result.plan.scenes.reduce((sum, scene) => sum + scene.selectedAssets.length, 0));
  });

  it('searches the cache first: a second run makes zero provider calls', async () => {
    const { deps, searchVideo, searchImages } = makeDeps();
    const input = makeInput();
    await planAssets(input, deps);
    const callsAfterFirst = searchVideo.mock.calls.length + searchImages.mock.calls.length;
    await planAssets(input, deps);
    const callsAfterSecond = searchVideo.mock.calls.length + searchImages.mock.calls.length;
    expect(callsAfterSecond).toBe(callsAfterFirst);
  });

  it('generates AI assets only when stock cannot cover, with documented justification', async () => {
    const scenePlan = makeScenePlan();
    scenePlan.scenes = [
      sceneFixture('scene-1'),
      sceneFixture('scene-2', { requiredVisualType: 'ai-image', primarySubject: 'plankton', location: 'deep ocean' }),
    ];
    const direction = makeVisualDirection();
    direction.directives = [
      directiveFixture('scene-1'),
      directiveFixture('scene-2', ['plankton bloom']),
    ];
    const input = makeInput(scenePlan, direction);
    const { deps, generateImage } = makeDeps();
    const result = await planAssets(input, deps);
    const aiScene = result.plan.scenes.find((scene) => scene.sceneId === 'scene-2')!;
    expect(generateImage).toHaveBeenCalled();
    expect(aiScene.generationDecisions[0]!.generate).toBe(true);
    expect(aiScene.generationDecisions[0]!.reason).toContain('insufficient');
    expect(aiScene.generationDecisions[0]!.prompt).toContain('plankton');
    expect(aiScene.selectedAssets.some((candidate) => candidate.source === 'ai')).toBe(true);
    expect(result.review.issues.some((issue) => issue.type === 'generation-misuse')).toBe(false);
  });

  it('revises affected scenes until the gate passes', async () => {
    // First pass serves poor-quality assets for the initial queries, so
    // every scene fails the quality gate. The revision loop re-collects
    // with refined queries, the provider mock serves its real pools for
    // those, and the plan passes on the next pass.
    const { deps } = makeDeps({ poorFirstPass: true });
    const result = await planAssets(makeInput(), deps, { threshold: 0.9 });
    expect(result.revisions).toBeGreaterThanOrEqual(1);
    expect(result.review.passed).toBe(true);
    expect(visualPlanSchema.safeParse(result.plan).success).toBe(true);
    expect(result.review.issues.some((issue) => issue.type === 'low-quality-asset')).toBe(false);
    for (const scene of result.plan.scenes) {
      expect(scene.selectedAssets.some((candidate) => candidate.asset.providerItemId.startsWith('vid-poor'))).toBe(false);
    }
  });

  it('bounds the revision loop and still returns a valid plan when nothing helps', async () => {
    const { deps, searchVideo } = makeDeps();
    // All searches return nothing: coverage can never be reached.
    searchVideo.mockResolvedValue([]);
    const input = makeInput();
    const result = await planAssets(input, deps, { maxRevisions: 2 });
    expect(result.revisions).toBeLessThanOrEqual(2);
    expect(visualPlanSchema.safeParse(result.plan).success).toBe(true);
    expect(result.review.passed).toBe(false);
  });

  it('throws a clear error when a scene has no assets and no generator', async () => {
    const scenePlan = makeScenePlan();
    scenePlan.scenes = [sceneFixture('scene-1'), sceneFixture('scene-2', { requiredVisualType: 'ai-image', primarySubject: 'plankton' })];
    const direction = makeVisualDirection();
    direction.directives = [directiveFixture('scene-1'), directiveFixture('scene-2', ['plankton bloom'])];
    const input = makeInput(scenePlan, direction);
    const { deps } = makeDeps();
    deps.generateImage = undefined;
    await expect(planAssets(input, deps)).rejects.toThrow(/no assets available/i);
  });
});

describe('collectSceneAssets', () => {
  it('fills coverage from b-roll queries and honors the memory limit', async () => {
    const input = makeInput();
    const scene = input.scenePlan.scenes[0]!;
    const directive = input.visualDirection.directives[0]!;
    const { deps } = makeDeps();
    const { assembly } = await collectSceneAssets(scene, directive, input, deps, { assetUses: {}, maxUsesPerAsset: 3 });
    expect(assembly.selectedAssets.length).toBeGreaterThanOrEqual(2);
    expect(assembly.sufficient).toBe(true);
    expect(assembly.licenseMetadata.every((metadata) => metadata.commercialUse)).toBe(true);
    expect(assembly.notes).toContain('covered');
  });
});
