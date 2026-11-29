import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  channelConfigSchema,
  creativeBlueprintSchema,
  researchReportSchema,
  scenePlanSchema,
  scriptReportSchema,
  visualDirectionOutputSchema,
  visualPlanningInputSchema,
  type CreativeBlueprint,
  type ScenePlan,
  type ScriptReport,
  type VisualPlanningInput,
} from '@cineflow/shared';
import { coverageFor, graphicsForScene, planVisualDirection, queriesForScene, reasonScene, styleForChannel } from './index.js';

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
    musicDirection: 'ambient drones, slow pulse',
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
    visualOpportunities: [
      { subject: 'trench', description: 'trench wall', visualTypes: ['photography', 'diagram'], citationIds: [] },
      { subject: 'plankton', description: 'bioluminescent glow', visualTypes: ['animation'], citationIds: [] },
    ],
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
        cameraLanguage: 'drone',
        transitionStyle: 'fade',
        soundPriority: 'medium',
        musicIntensity: 0.5,
        silenceOpportunity: false,
        graphicOpportunity: false,
        expectedVisualDensity: 0.5,
        sceneConfidence: 0.8,
        composition: {
          subjectPlacement: 'center',
          negativeSpace: 0.6,
          focusDirection: 'screen-right',
          depth: 0.8,
          foreground: 'framing arch',
          background: 'the deep ocean',
          visualHierarchy: 'environment leads, subject anchored center',
        },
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
        secondarySubject: '',
        action: 'close up on the glow',
        location: 'deep ocean',
        historicalPeriod: '',
        timeOfDay: 'night',
        requiredVisualType: 'animation',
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
      { sceneId: 'scene-2', durationSec: 14, attentionCurve: 'peak' },
    ],
    totalDurationSec: 26,
    sceneConfidence: 0.82,
  });
}

function makeInput(): VisualPlanningInput {
  return visualPlanningInputSchema.parse({
    channel: makeChannel(),
    research: makeResearch(),
    script: makeScript(),
    creativeDirection: makeBlueprint(),
    scenePlan: makeScenePlan(),
  });
}

describe('planVisualDirection', () => {
  it('produces a schema-valid directive per scene', () => {
    const input = makeInput();
    const result = planVisualDirection(input);
    expect(result.issues).toEqual([]);
    expect(visualDirectionOutputSchema.safeParse(result.plan).success).toBe(true);
    expect(result.plan.directives).toHaveLength(2);
    expect(result.plan.scriptId).toBe('deep-ocean-trench');
  });

  it('maps scene fields into the directive', () => {
    const result = planVisualDirection(makeInput());
    const first = result.plan.directives[0]!;
    expect(first.sceneId).toBe('scene-1');
    expect(first.camera).toBe('drone');
    expect(first.transition).toBe('fade');
    expect(first.durationSec).toBe(12);
    expect(first.emotion).toBe('curiosity');
    expect(first.cameraIntent).toContain('drone');
    expect(first.music).toContain('ambient');
  });

  it('uses timing points when present', () => {
    const result = planVisualDirection(makeInput());
    expect(result.plan.directives[1]!.durationSec).toBe(14);
  });

  it('derives asset queries from subject, location, and action', () => {
    const result = planVisualDirection(makeInput());
    for (const directive of result.plan.directives) {
      expect(directive.assetQueries.length).toBeGreaterThanOrEqual(1);
      for (const query of directive.assetQueries) {
        expect(query.length).toBeGreaterThanOrEqual(3);
      }
    }
  });

  it('initializes visual memory from the channel limit', () => {
    const result = planVisualDirection(makeInput());
    expect(result.plan.visualMemory.maxUsesPerAsset).toBe(makeChannel().visual.diversity.maxUsesPerAsset);
    expect(result.plan.visualMemory.assetUses).toEqual({});
  });

  it('is deterministic', () => {
    expect(planVisualDirection(makeInput()).plan).toEqual(planVisualDirection(makeInput()).plan);
  });
});

describe('reasonScene', () => {
  it('classifies setup scenes as establish and climax as reveal', () => {
    const input = makeInput();
    const blueprint = makeBlueprint();
    const research = makeResearch();
    expect(reasonScene(input.scenePlan.scenes[0]!, blueprint, research).primaryVisualObjective).toBe('establish');
    expect(reasonScene(input.scenePlan.scenes[1]!, blueprint, research).primaryVisualObjective).toBe('reveal');
  });

  it('demands authenticity for historical periods', () => {
    const input = makeInput();
    const scene = { ...input.scenePlan.scenes[0]!, historicalPeriod: 'Roman era' };
    expect(reasonScene(scene, makeBlueprint(), makeResearch()).historicalAuthenticity).toBe(0.9);
  });

  it('flags diagram, map, and infographic opportunities', () => {
    const input = makeInput();
    const scene = {
      ...input.scenePlan.scenes[0]!,
      requiredVisualType: 'diagram' as const,
      graphicOpportunity: true,
      visualComplexity: 0.8,
    };
    const reasoning = reasonScene(scene, makeBlueprint(), makeResearch());
    expect(reasoning.diagramOpportunity).toBe(true);
    expect(reasoning.infographicOpportunity).toBe(true);
  });

  it('derives required b-roll from the secondary subject', () => {
    const input = makeInput();
    const reasoning = reasonScene(input.scenePlan.scenes[0]!, makeBlueprint(), makeResearch());
    expect(reasoning.requiredBroll).toContain('plankton');
  });
});

describe('coverageFor', () => {
  it('maps drone to wide and close-up to macro', () => {
    const input = makeInput();
    expect(coverageFor(input.scenePlan.scenes[0]!)).toBe('wide');
    expect(coverageFor(input.scenePlan.scenes[1]!)).toBe('macro');
  });
});

describe('styleForChannel and graphicsForScene', () => {
  it('resolves channel tone to a canonical style', () => {
    expect(styleForChannel('documentary')).toBe('documentary');
    expect(styleForChannel('education')).toBe('educational');
    expect(styleForChannel('unknown vibe')).toBe('cinematic');
  });

  it('builds graphic opportunities from reasoning', () => {
    const input = makeInput();
    const scene = { ...input.scenePlan.scenes[1]!, graphicOpportunity: true, visualComplexity: 0.8 };
    const reasoning = reasonScene(scene, makeBlueprint(), makeResearch());
    const graphics = graphicsForScene(scene, reasoning);
    expect(graphics).toContain('text overlay');
  });
});

describe('queriesForScene', () => {
  it('never returns empty queries', () => {
    const input = makeInput();
    for (const scene of input.scenePlan.scenes) {
      expect(queriesForScene(scene).length).toBeGreaterThan(0);
    }
  });
});
