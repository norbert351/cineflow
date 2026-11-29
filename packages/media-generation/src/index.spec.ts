import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  channelConfigSchema,
  sceneShotSchema,
  visualDirectiveSchema,
  type SceneShot,
  type VisualDirective,
} from '@cineflow/shared';
import {
  GENERATION_COST_PER_IMAGE_USD,
  aspectRatioFor,
  buildGenerationPrompt,
  decideGeneration,
  estimateGenerationCost,
  generationCategoryFor,
} from './index.js';

function makeChannel() {
  const raw = readFileSync(new URL('../../../configs/channels/documentary-deep-currents.json', import.meta.url), 'utf8');
  return channelConfigSchema.parse(JSON.parse(raw));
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

describe('generationCategoryFor', () => {
  it('maps historical periods to reconstruction categories', () => {
    expect(generationCategoryFor(makeScene({ historicalPeriod: 'Roman era' }), makeDirective())).toBe('ancient-civilizations');
    expect(generationCategoryFor(makeScene({ historicalPeriod: 'Victorian London' }), makeDirective())).toBe(
      'historical-reconstruction',
    );
  });

  it('maps diagram types to conceptual diagrams', () => {
    expect(generationCategoryFor(makeScene({ requiredVisualType: 'diagram' }), makeDirective())).toBe('conceptual-diagram');
    expect(generationCategoryFor(makeScene({ requiredVisualType: 'map' }), makeDirective())).toBe('conceptual-diagram');
  });

  it('maps macro cameras to microscopic or impossible-camera', () => {
    expect(generationCategoryFor(makeScene({ cameraLanguage: 'macro', visualComplexity: 0.8 }), makeDirective())).toBe(
      'microscopic',
    );
    expect(generationCategoryFor(makeScene({ cameraLanguage: 'macro', visualComplexity: 0.3 }), makeDirective())).toBe(
      'impossible-camera',
    );
  });

  it('maps impossible angles', () => {
    expect(generationCategoryFor(makeScene({ cameraLanguage: 'pov' }), makeDirective())).toBe('impossible-camera');
  });

  it('defaults to unavailable-footage', () => {
    expect(generationCategoryFor(makeScene(), makeDirective())).toBe('unavailable-footage');
  });
});

describe('aspectRatioFor', () => {
  it('uses landscape for youtube', () => {
    expect(aspectRatioFor(makeChannel())).toBe('landscape');
  });
});

describe('buildGenerationPrompt', () => {
  it('embeds scene subject, action, location, period, and style', () => {
    const scene = makeScene({ historicalPeriod: 'Roman era' });
    const prompt = buildGenerationPrompt(scene, makeDirective());
    expect(prompt).toContain('deep ocean trench');
    expect(prompt).toContain('Roman era');
    expect(prompt).toContain('photorealistic');
  });

  it('switches to diagram style for conceptual categories', () => {
    const scene = makeScene({ requiredVisualType: 'diagram' });
    expect(buildGenerationPrompt(scene, makeDirective())).toContain('diagram style');
  });
});

describe('decideGeneration', () => {
  it('refuses generation when coverage is sufficient, with a documented reason', () => {
    const decision = decideGeneration(makeScene(), makeDirective(), { sufficient: true, coverageRatio: 1, candidateCount: 3 }, makeChannel());
    expect(decision.generate).toBe(false);
    expect(decision.category).toBe('none');
    expect(decision.reason).toContain('sufficient');
    expect(decision.estimatedCostUsd).toBe(0);
  });

  it('decides to generate when coverage is insufficient', () => {
    const decision = decideGeneration(makeScene(), makeDirective(), { sufficient: false, coverageRatio: 0.5, candidateCount: 1 }, makeChannel());
    expect(decision.generate).toBe(true);
    expect(decision.reason).toContain('insufficient');
    expect(decision.estimatedCostUsd).toBe(GENERATION_COST_PER_IMAGE_USD);
    expect(decision.fallbackToStock).toBe(true);
  });

  it('is deterministic', () => {
    const coverage = { sufficient: false, coverageRatio: 0.5, candidateCount: 1 };
    expect(decideGeneration(makeScene(), makeDirective(), coverage, makeChannel())).toEqual(
      decideGeneration(makeScene(), makeDirective(), coverage, makeChannel()),
    );
  });
});

describe('estimateGenerationCost', () => {
  it('scales linearly and floors at zero', () => {
    expect(estimateGenerationCost(2)).toBeCloseTo(0.1);
    expect(estimateGenerationCost(0)).toBe(0);
    expect(estimateGenerationCost(-3)).toBe(0);
  });
});
