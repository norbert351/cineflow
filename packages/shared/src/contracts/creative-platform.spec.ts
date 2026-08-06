import { describe, expect, it } from 'vitest';
import {
  EMOTIONS,
  NARRATIVE_ARC_STEPS,
  creativeBlueprintSchema,
  creativeReviewSchema,
  emotionPointSchema,
  pacingPointSchema,
  retentionRiskPointSchema,
  tensionPlanSchema,
  timelinePointSchema,
} from './creative-platform.js';

describe('creative platform contracts', () => {
  it('defines 14 emotions and 6 arc steps', () => {
    expect(EMOTIONS).toHaveLength(14);
    expect(EMOTIONS).toContain('curiosity');
    expect(EMOTIONS).toContain('resolution');
    expect(NARRATIVE_ARC_STEPS).toEqual(['curiosity', 'discovery', 'escalation', 'reveal', 'reflection', 'resolution']);
  });

  it('accepts an emotion point', () => {
    expect(
      emotionPointSchema.parse({
        chapterId: 'chapter-1',
        primary: 'curiosity',
        secondary: 'mystery',
        energy: 0.7,
        intensity: 0.8,
        viewerExpectation: 'the answer to the opening question',
        transitionEmotion: 'discovery',
      }).primary,
    ).toBe('curiosity');
  });

  it('accepts a pacing point', () => {
    expect(
      pacingPointSchema.parse({
        chapterId: 'chapter-2',
        mode: 'brisk',
        energy: 0.8,
        sentenceLength: 'short',
        density: 0.6,
      }).mode,
    ).toBe('brisk');
  });

  it('accepts a retention risk point', () => {
    expect(
      retentionRiskPointSchema.parse({
        chapterId: 'chapter-3',
        risk: 'high',
        predictedDropOff: 0.4,
        reason: 'long technical explanation',
        recommendation: 'split into two shorter segments',
      }).risk,
    ).toBe('high');
  });

  it('accepts a tension plan with delayed reveals', () => {
    const plan = tensionPlanSchema.parse({
      questions: ['Why did Rome fall?'],
      mysteries: ['The lost mortar recipe'],
      delayedReveals: [{ setup: 'aqueduct secret', payoffChapterId: 'chapter-4' }],
      payoffs: ['mortar revealed'],
      conflict: ['historians disagree'],
      resolution: 'both theories presented',
    });
    expect(plan.delayedReveals).toHaveLength(1);
  });

  it('accepts a timeline point', () => {
    expect(
      timelinePointSchema.parse({
        chapterId: 'chapter-5',
        targetDurationSec: 90,
        energy: 0.6,
        pacing: 'steady',
        visualDensity: 0.7,
        musicIntensity: 0.5,
        transitionStyle: 'crossfade',
        silenceOpportunities: ['after the reveal'],
      }).transitionStyle,
    ).toBe('crossfade');
  });

  it('accepts a full creative review', () => {
    const review = creativeReviewSchema.parse({
      schemaVersion: '1.0.0',
      blueprintId: 'blueprint-1',
      scores: {
        curiosity: 0.8,
        emotionalConsistency: 0.7,
        retention: 0.75,
        pacing: 0.7,
        narrativeProgression: 0.8,
        revealTiming: 0.7,
        endingSatisfaction: 0.8,
        overall: 0.75,
      },
      issues: [{ type: 'pacing-drag', severity: 'medium', detail: 'chapter 3 drags', chapterId: 'chapter-3' }],
      weakChapters: ['chapter-3'],
      passed: true,
      revision: 1,
    });
    expect(review.scores.overall).toBe(0.75);
  });

  it('accepts a complete creative blueprint', () => {
    const blueprint = creativeBlueprintSchema.parse({
      schemaVersion: '1.0.0',
      scriptId: 'script-1',
      openingEmotion: 'curiosity',
      primaryEmotion: 'wonder',
      secondaryEmotion: 'mystery',
      endingEmotion: 'satisfaction',
      narrativeArc: ['curiosity', 'discovery', 'escalation', 'reveal', 'reflection', 'resolution'],
      emotionTimeline: [
        {
          chapterId: 'chapter-1',
          primary: 'curiosity',
          secondary: 'mystery',
          energy: 0.7,
          intensity: 0.8,
          viewerExpectation: 'the answer',
          transitionEmotion: 'discovery',
        },
      ],
      retentionTimeline: [],
      chapterEnergy: [
        { chapterId: 'chapter-1', mode: 'brisk', energy: 0.7, sentenceLength: 'short', density: 0.6 },
      ],
      revealPlan: {
        questions: ['Why did Rome fall?'],
        mysteries: [],
        delayedReveals: [],
        payoffs: [],
        conflict: [],
        resolution: 'both sides presented',
      },
      transitionPlan: [
        { fromChapterId: 'chapter-1', toChapterId: 'chapter-2', style: 'crossfade' },
      ],
      musicDirection: 'orchestral, rising tension into the reveal',
      silencePlan: ['beat after the reveal'],
      visualDensityTargets: [{ chapterId: 'chapter-1', density: 0.7 }],
      audienceJourney: ['curious', 'engaged', 'surprised', 'satisfied'],
      creativeConfidence: 0.78,
    });
    expect(blueprint.openingEmotion).toBe('curiosity');
    expect(blueprint.creativeConfidence).toBe(0.78);
  });
});
