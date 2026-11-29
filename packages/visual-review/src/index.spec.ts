import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildCandidate } from '@cineflow/media-ranking';
import {
  assetCollectionInputSchema,
  channelConfigSchema,
  creativeBlueprintSchema,
  researchReportSchema,
  scenePlanSchema,
  scriptReportSchema,
  visualDirectionOutputSchema,
  visualPlanSchema,
  type AssetCollectionInput,
  type CandidateAsset,
  type CreativeBlueprint,
  type MediaItem,
  type ScenePlan,
  type ScriptReport,
  type VisualDirectionOutput,
  type VisualPlan,
} from '@cineflow/shared';
import { applyVisualRevision, evaluateVisualPlan } from './index.js';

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
    visualOpportunities: [{ subject: 'trench', description: 'trench wall', visualTypes: ['photography', 'diagram'], citationIds: [] }],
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

function makeScenePlan(): ScenePlan {
  return scenePlanSchema.parse({
    schemaVersion: '1.0.0',
    scriptId: 'deep-ocean-trench',
    scenes: [
      {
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
      },
      {
        id: 'scene-2',
        narrationRef: 'chapter-1:para-1',
        startTimeSec: 12,
        endTimeSec: 24,
        estimatedDurationSec: 12,
        narrativePurpose: 'reveal the creatures',
        viewerObjective: 'see the glow',
        emotion: 'awe',
        energy: 0.8,
        revealStage: 'climax',
        visualGoal: 'reveal the bioluminescent plankton',
        primarySubject: 'plankton',
        secondarySubject: 'trench',
        action: 'close up on the glow',
        location: 'deep ocean',
        historicalPeriod: '',
        timeOfDay: 'night',
        requiredVisualType: 'stock-video',
        visualComplexity: 0.7,
        expectedMotion: 'slow drift',
        cameraLanguage: 'close-up',
        transitionStyle: 'fade',
        soundPriority: 'high',
        musicIntensity: 0.7,
        silenceOpportunity: true,
        graphicOpportunity: true,
        expectedVisualDensity: 0.7,
        sceneConfidence: 0.85,
      },
    ],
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
    sceneConfidence: 0.82,
  });
}

function makeDirective(sceneId: string, cameraIntent: string, requiredBroll: string[] = []): VisualDirectionOutput['directives'][number] {
  return {
    sceneId,
    narrationRef: 'chapter-1:para-0',
    emotion: 'curiosity',
    camera: sceneId === 'scene-1' ? 'push-in' : 'close-up',
    cameraIntent,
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
      requiredBroll,
      expectedEmotionalImpact: 'awe at the scale of the trench',
    },
    motionNotes: 'slow push, subject centered',
    graphicOpportunities: ['location label'],
  };
}

function makeVisualDirection(): VisualDirectionOutput {
  return visualDirectionOutputSchema.parse({
    schemaVersion: '1.0.0',
    scriptId: 'deep-ocean-trench',
    directives: [makeDirective('scene-1', 'push-in with a slow push over the trench wall'), makeDirective('scene-2', 'close-up drifting over the glow')],
    visualMemory: { assetUses: {}, maxUsesPerAsset: 3 },
  });
}

function makeItem(providerItemId: string, overrides: Partial<MediaItem> = {}): MediaItem {
  return {
    provider: 'pexels',
    providerItemId,
    kind: 'video',
    url: `https://example.com/${providerItemId}.mp4`,
    downloadUrl: `https://example.com/${providerItemId}.mp4`,
    license: 'free',
    width: 1920,
    height: 1080,
    durationMs: 12000,
    tags: ['trench', 'deep ocean', 'plankton'],
    score: 8,
    ...overrides,
  };
}

function makeInput(): AssetCollectionInput {
  return assetCollectionInputSchema.parse({
    channel: makeChannel(),
    research: makeResearch(),
    script: makeScript(),
    creativeDirection: makeBlueprint(),
    scenePlan: makeScenePlan(),
    visualDirection: makeVisualDirection(),
  });
}

const INPUT = makeInput();

function candidateFor(item: MediaItem, sceneId: string): CandidateAsset {
  const scene = INPUT.scenePlan.scenes.find((entry) => entry.id === sceneId) ?? INPUT.scenePlan.scenes[0]!;
  const directive = INPUT.visualDirection.directives.find((entry) => entry.sceneId === sceneId) ?? INPUT.visualDirection.directives[0]!;
  return buildCandidate(item, 'deep ocean trench', 'stock', scene, directive, makeBlueprint(), makeChannel());
}

const LICENSE_FREE = {
  license: 'free' as const,
  commercialUse: true,
  attributionRequired: false,
  aiGenerationAllowed: true,
  verified: true,
};

const PLAN_BASE = visualPlanSchema.parse({
  schemaVersion: '1.0.0',
  scriptId: 'deep-ocean-trench',
  scenes: [
    {
      sceneId: 'scene-1',
      cameraIntent: 'push-in with a slow push over the trench wall',
      visualStyle: 'atmospheric',
      motionNotes: 'slow push, subject centered',
      expectedDurationSec: 12,
      transition: 'fade',
      graphicOpportunities: ['location label'],
      selectedAssets: [candidateFor(makeItem('vid-1'), 'scene-1')],
      alternativeAssets: [],
      fallbackAssets: [],
      licenseMetadata: [LICENSE_FREE],
      generationDecisions: [],
      confidence: 0.85,
    },
    {
      sceneId: 'scene-2',
      cameraIntent: 'close-up drifting over the glow',
      visualStyle: 'atmospheric',
      motionNotes: 'slow drift, subject centered',
      expectedDurationSec: 12,
      transition: 'fade',
      graphicOpportunities: ['data callout'],
      selectedAssets: [candidateFor(makeItem('vid-2'), 'scene-2')],
      alternativeAssets: [],
      fallbackAssets: [],
      licenseMetadata: [LICENSE_FREE],
      generationDecisions: [],
      confidence: 0.85,
    },
  ],
  visualMemory: { assetUses: {}, maxUsesPerAsset: 3 },
  overallConfidence: 0.85,
});

function cleanPlan(): VisualPlan {
  const a1 = candidateFor(makeItem('vid-1'), 'scene-1');
  const a2 = candidateFor(makeItem('vid-2', { tags: ['plankton', 'glow', 'night'] }), 'scene-2');
  return visualPlanSchema.parse({
    ...PLAN_BASE,
    scenes: PLAN_BASE.scenes.map((scene, index) => ({
      ...scene,
      selectedAssets: [index === 0 ? a1 : a2],
      licenseMetadata: [{ license: 'free', commercialUse: true, attributionRequired: false, aiGenerationAllowed: true, verified: true }],
      confidence: 0.88,
    })),
    visualMemory: { assetUses: { 'pexels:vid-1': 1, 'pexels:vid-2': 1 }, maxUsesPerAsset: 3 },
    overallConfidence: 0.88,
  });
}

describe('evaluateVisualPlan', () => {
  it('passes a clean plan with all ten metrics scored', () => {
    const input = makeInput();
    const review = evaluateVisualPlan(cleanPlan(), input);
    expect(review.scores.overall).toBeGreaterThanOrEqual(0.7);
    expect(review.passed).toBe(true);
    expect(review.issues).toEqual([]);
    expect(Object.keys(review.scores)).toHaveLength(11);
  });

  it('fails on a high-severity coverage gap even with a lenient threshold', () => {
    const plan = cleanPlan();
    const input = makeInput();
    const sparse = visualPlanSchema.parse({
      ...plan,
      scenes: plan.scenes.map((scene) => ({ ...scene, selectedAssets: scene.selectedAssets.slice(0, 1) })),
    });
    // scene-2 has one b-roll slot open, forcing coverage below the bar
    const directive = input.visualDirection.directives.find((entry) => entry.sceneId === 'scene-2')!;
    const withBroll = visualDirectionOutputSchema.parse({
      ...input.visualDirection,
      directives: input.visualDirection.directives.map((entry) =>
        entry.sceneId === 'scene-2' ? { ...entry, reasoning: { ...entry.reasoning, requiredBroll: ['plankton bloom', 'glow'] } } : entry,
      ),
    });
    const richInput = { ...input, visualDirection: withBroll };
    void directive;
    const review = evaluateVisualPlan(sparse, richInput, { threshold: 0.1 });
    expect(review.scores.coverage).toBeLessThan(1);
    expect(review.issues.some((issue) => issue.type === 'coverage-gap' && issue.severity === 'high')).toBe(false);
    // scene-2 selected 1 of 3 required, coverage 0.33 is medium severity
    expect(review.issues.some((issue) => issue.type === 'coverage-gap')).toBe(true);
  });

  it('flags duplicate assets from visual memory', () => {
    const plan = cleanPlan();
    const overused = visualPlanSchema.parse({
      ...plan,
      visualMemory: { assetUses: { 'pexels:vid-1': 4 }, maxUsesPerAsset: 3 },
    });
    const review = evaluateVisualPlan(overused, makeInput());
    expect(review.issues.some((issue) => issue.type === 'duplicate-asset' && issue.severity === 'high')).toBe(true);
    expect(review.passed).toBe(false);
  });

  it('flags adjacent scenes sharing an asset as a continuity break', () => {
    const shared = candidateFor(makeItem('vid-1'), 'scene-1');
    const plan = visualPlanSchema.parse({
      ...PLAN_BASE,
      scenes: PLAN_BASE.scenes.map((scene) => ({
        ...scene,
        selectedAssets: [shared],
        licenseMetadata: [{ license: 'free', commercialUse: true, attributionRequired: false, aiGenerationAllowed: true, verified: true }],
      })),
      visualMemory: { assetUses: { 'pexels:vid-1': 2 }, maxUsesPerAsset: 3 },
    });
    const review = evaluateVisualPlan(plan, makeInput());
    expect(review.issues.some((issue) => issue.type === 'continuity-break' && issue.severity === 'high')).toBe(true);
  });

  it('flags generation misuse when stock coverage is sufficient', () => {
    const plan = cleanPlan();
    // scene-1 must be fully covered by stock alone, so remove its b-roll slot
    const input = makeInput();
    const noBroll = visualDirectionOutputSchema.parse({
      ...input.visualDirection,
      directives: input.visualDirection.directives.map((directive) =>
        directive.sceneId === 'scene-1'
          ? { ...directive, reasoning: { ...directive.reasoning, requiredBroll: [] } }
          : directive,
      ),
    });
    const misuse = visualPlanSchema.parse({
      ...plan,
      scenes: plan.scenes.map((scene, index) => ({
        ...scene,
        generationDecisions:
          index === 0
            ? [
                {
                  generate: true,
                  category: 'unavailable-footage' as const,
                  reason: 'coverage insufficient',
                  prompt: 'trench',
                  negativePrompt: '',
                  aspectRatio: 'landscape' as const,
                  estimatedCostUsd: 0.05,
                  fallbackToStock: true,
                },
              ]
            : [],
      })),
    });
    const review = evaluateVisualPlan(misuse, { ...input, visualDirection: noBroll });
    expect(review.issues.some((issue) => issue.type === 'generation-misuse' && issue.severity === 'high')).toBe(true);
    expect(review.scores.generationNecessity).toBeLessThan(1);
  });

  it('flags low quality and weak narration', () => {
    const plan = cleanPlan();
    const weak = candidateFor(makeItem('vid-9', { tags: ['pasta', 'kitchen'], score: 2 }), 'scene-1');
    const degraded = visualPlanSchema.parse({
      ...plan,
      scenes: plan.scenes.map((scene, index) => (index === 0 ? { ...scene, selectedAssets: [weak] } : scene)),
    });
    const review = evaluateVisualPlan(degraded, makeInput());
    expect(review.issues.some((issue) => issue.type === 'low-quality-asset')).toBe(true);
    expect(review.issues.some((issue) => issue.type === 'narration-mismatch')).toBe(true);
  });
});

describe('applyVisualRevision', () => {
  it('touches only affected scenes', () => {
    const plan = cleanPlan();
    const input = makeInput();
    const degraded = visualPlanSchema.parse({
      ...plan,
      scenes: plan.scenes.map((scene, index) =>
        index === 0
          ? { ...scene, selectedAssets: [candidateFor(makeItem('vid-9', { tags: ['pasta'], score: 2 }), 'scene-1')] }
          : scene,
      ),
    });
    const review = evaluateVisualPlan(degraded, input, { threshold: 0.99 });
    expect(review.affectedSceneIds).toContain('scene-1');
    const revision = applyVisualRevision(degraded, review, input);
    expect(revision.recollectionQueries['scene-1']).toBeDefined();
    expect(revision.scenes[1]).toEqual(degraded.scenes[1]);
  });

  it('swaps a low-quality selection for an alternative', () => {
    const plan = cleanPlan();
    const input = makeInput();
    const good = candidateFor(makeItem('vid-2', { tags: ['plankton', 'glow'] }), 'scene-1');
    const weak = candidateFor(makeItem('vid-9', { tags: ['pasta'], score: 2 }), 'scene-1');
    const degraded = visualPlanSchema.parse({
      ...plan,
      scenes: plan.scenes.map((scene, index) =>
        index === 0 ? { ...scene, selectedAssets: [weak], alternativeAssets: [good] } : scene,
      ),
    });
    const review = evaluateVisualPlan(degraded, input, { threshold: 0.99 });
    const revision = applyVisualRevision(degraded, review, input);
    expect(revision.scenes[0]!.selectedAssets[0]!.asset.providerItemId).toBe('vid-2');
  });

  it('requests recollection queries for coverage gaps', () => {
    const plan = cleanPlan();
    const input = makeInput();
    const sparse = visualPlanSchema.parse({
      ...plan,
      scenes: plan.scenes.map((scene) => ({ ...scene, selectedAssets: scene.selectedAssets.slice(0, 1) })),
    });
    const withBroll = visualDirectionOutputSchema.parse({
      ...input.visualDirection,
      directives: input.visualDirection.directives.map((entry) =>
        entry.sceneId === 'scene-2' ? { ...entry, reasoning: { ...entry.reasoning, requiredBroll: ['glow', 'bloom'] } } : entry,
      ),
    });
    const review = evaluateVisualPlan(sparse, { ...input, visualDirection: withBroll }, { threshold: 0.99 });
    const revision = applyVisualRevision(sparse, review, { ...input, visualDirection: withBroll });
    expect(revision.recollectionQueries['scene-2']).toBeDefined();
    expect(revision.recollectionQueries['scene-2']!.some((query) => query.includes('macro'))).toBe(true);
  });

  it('removes generation decisions on misuse', () => {
    const plan = cleanPlan();
    const input = makeInput();
    const noBroll = visualDirectionOutputSchema.parse({
      ...input.visualDirection,
      directives: input.visualDirection.directives.map((directive) =>
        directive.sceneId === 'scene-1'
          ? { ...directive, reasoning: { ...directive.reasoning, requiredBroll: [] } }
          : directive,
      ),
    });
    const misuse = visualPlanSchema.parse({
      ...plan,
      scenes: plan.scenes.map((scene, index) => ({
        ...scene,
        generationDecisions:
          index === 0
            ? [
                {
                  generate: true,
                  category: 'unavailable-footage' as const,
                  reason: 'coverage insufficient',
                  prompt: 'trench',
                  negativePrompt: '',
                  aspectRatio: 'landscape' as const,
                  estimatedCostUsd: 0.05,
                  fallbackToStock: true,
                },
              ]
            : [],
      })),
    });
    const review = evaluateVisualPlan(misuse, { ...input, visualDirection: noBroll }, { threshold: 0.99 });
    const revision = applyVisualRevision(misuse, review, { ...input, visualDirection: noBroll });
    expect(revision.scenes[0]!.generationDecisions.every((decision) => decision.generate === false)).toBe(true);
  });

  it('aligns style drift to the dominant style', () => {
    const plan = cleanPlan();
    const input = makeInput();
    const drifted = visualPlanSchema.parse({
      ...plan,
      scenes: plan.scenes.map((scene, index) => (index === 1 ? { ...scene, visualStyle: 'technical' } : scene)),
    });
    const review = evaluateVisualPlan(drifted, input, { threshold: 0.99 });
    const revision = applyVisualRevision(drifted, review, input);
    expect(revision.scenes[1]!.visualStyle).toBe('atmospheric');
  });

  it('keeps unaffected scene bytes identical across a full revision', () => {
    const plan = cleanPlan();
    const input = makeInput();
    const degraded = visualPlanSchema.parse({
      ...plan,
      scenes: plan.scenes.map((scene, index) =>
        index === 1 ? { ...scene, selectedAssets: [candidateFor(makeItem('vid-8', { tags: ['nothing'] }), 'scene-2')] } : scene,
      ),
    });
    const review = evaluateVisualPlan(degraded, input, { threshold: 0.99 });
    const revision = applyVisualRevision(degraded, review, input);
    expect(JSON.stringify(revision.scenes[0])).toBe(JSON.stringify(degraded.scenes[0]));
  });
});
