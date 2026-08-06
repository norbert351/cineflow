import { describe, expect, it } from 'vitest';
import type { CreativeBlueprint, EmotionPoint, PacingPoint, RetentionRiskPoint, ScriptReport } from '@cineflow/shared';
import { evaluateCreative } from './evaluate.js';

const BLUEPRINT: CreativeBlueprint = {
  schemaVersion: '1.0.0',
  scriptId: 'script-1',
  openingEmotion: 'curiosity',
  primaryEmotion: 'wonder',
  secondaryEmotion: 'mystery',
  endingEmotion: 'satisfaction',
  narrativeArc: ['curiosity', 'discovery', 'escalation', 'reveal', 'reflection', 'resolution'],
  emotionTimeline: [],
  retentionTimeline: [],
  chapterEnergy: [],
  revealPlan: {
    questions: ['Why did Rome fall?'],
    mysteries: [],
    delayedReveals: [{ setup: 'the aqueduct secret', payoffChapterId: 'chapter-3' }],
    payoffs: [],
    conflict: [],
    resolution: 'both sides',
  },
  transitionPlan: [],
  musicDirection: 'orchestral',
  silencePlan: [],
  visualDensityTargets: [],
  audienceJourney: ['curious', 'engaged', 'satisfied'],
  creativeConfidence: 0.7,
};

const EMOTIONS: EmotionPoint[] = [
  { chapterId: 'chapter-1', primary: 'curiosity', secondary: 'mystery', energy: 0.7, intensity: 0.8, viewerExpectation: 'x', transitionEmotion: 'discovery' },
  { chapterId: 'chapter-2', primary: 'discovery', secondary: 'wonder', energy: 0.7, intensity: 0.7, viewerExpectation: 'x', transitionEmotion: 'escalation' },
  { chapterId: 'chapter-3', primary: 'escalation', secondary: 'tension', energy: 0.85, intensity: 0.9, viewerExpectation: 'x', transitionEmotion: 'awe' },
  { chapterId: 'chapter-4', primary: 'reflection', secondary: 'empathy', energy: 0.4, intensity: 0.6, viewerExpectation: 'x', transitionEmotion: 'satisfaction' },
];

const PACING: PacingPoint[] = [
  { chapterId: 'chapter-1', mode: 'steady', energy: 0.7, sentenceLength: 'medium', density: 0.5 },
  { chapterId: 'chapter-2', mode: 'brisk', energy: 0.7, sentenceLength: 'medium', density: 0.6 },
  { chapterId: 'chapter-3', mode: 'fast', energy: 0.85, sentenceLength: 'short', density: 0.8 },
  { chapterId: 'chapter-4', mode: 'slow', energy: 0.4, sentenceLength: 'long', density: 0.35 },
];

const SCRIPT = {} as ScriptReport;

describe('evaluateCreative', () => {
  it('produces scores in range and an overall', () => {
    const review = evaluateCreative(SCRIPT, { blueprint: BLUEPRINT, emotions: EMOTIONS, pacing: PACING, retention: [] });
    const metrics = ['curiosity', 'emotionalConsistency', 'retention', 'pacing', 'narrativeProgression', 'revealTiming', 'endingSatisfaction', 'overall'] as const;
    for (const metric of metrics) {
      expect(review.scores[metric]).toBeGreaterThanOrEqual(0);
      expect(review.scores[metric]).toBeLessThanOrEqual(1);
    }
  });

  it('scores a strong blueprint as passing', () => {
    const review = evaluateCreative(SCRIPT, { blueprint: BLUEPRINT, emotions: EMOTIONS, pacing: PACING, retention: [] });
    expect(review.passed).toBe(true);
    expect(review.weakChapters).toHaveLength(0);
  });

  it('flags retention risks as weak chapters', () => {
    const retention: RetentionRiskPoint[] = [
      { chapterId: 'chapter-2', risk: 'high', predictedDropOff: 0.6, reason: 'slow pacing', recommendation: 'tighten' },
    ];
    const review = evaluateCreative(SCRIPT, { blueprint: BLUEPRINT, emotions: EMOTIONS, pacing: PACING, retention });
    expect(review.weakChapters).toContain('chapter-2');
    expect(review.issues.some((i) => i.type === 'retention-drop')).toBe(true);
  });

  it('detects reveal timing that lands too early', () => {
    const earlyBlueprint = {
      ...BLUEPRINT,
      revealPlan: { ...BLUEPRINT.revealPlan, delayedReveals: [{ setup: 's', payoffChapterId: 'chapter-1' }] },
    };
    const review = evaluateCreative(SCRIPT, { blueprint: earlyBlueprint, emotions: EMOTIONS, pacing: PACING, retention: [] });
    expect(review.scores.revealTiming).toBeLessThan(0.9);
  });
});
