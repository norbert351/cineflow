import { describe, expect, it } from 'vitest';
import type { CreativeBlueprint, CreativeReview, EmotionPoint, PacingPoint } from '@cineflow/shared';
import { applyCreativeRevision, reviseCreative } from './loop.js';

const BLUEPRINT: CreativeBlueprint = {
  schemaVersion: '1.0.0',
  scriptId: 'script-1',
  openingEmotion: 'mystery',
  primaryEmotion: 'wonder',
  secondaryEmotion: 'mystery',
  endingEmotion: 'reflection',
  narrativeArc: ['curiosity', 'discovery', 'escalation', 'reveal', 'reflection', 'resolution'],
  emotionTimeline: [],
  retentionTimeline: [],
  chapterEnergy: [],
  revealPlan: {
    questions: [],
    mysteries: [],
    delayedReveals: [{ setup: 's', payoffChapterId: 'chapter-1' }],
    payoffs: [],
    conflict: [],
    resolution: '',
  },
  transitionPlan: [],
  musicDirection: 'orchestral',
  silencePlan: [],
  visualDensityTargets: [],
  audienceJourney: ['curious'],
  creativeConfidence: 0.5,
};

const EMOTIONS: EmotionPoint[] = [
  { chapterId: 'chapter-1', primary: 'curiosity', secondary: 'mystery', energy: 0.9, intensity: 0.8, viewerExpectation: 'x', transitionEmotion: 'discovery' },
  { chapterId: 'chapter-2', primary: 'discovery', secondary: 'wonder', energy: 0.2, intensity: 0.7, viewerExpectation: 'x', transitionEmotion: 'escalation' },
  { chapterId: 'chapter-3', primary: 'escalation', secondary: 'tension', energy: 0.85, intensity: 0.9, viewerExpectation: 'x', transitionEmotion: 'awe' },
];

const PACING: PacingPoint[] = [
  { chapterId: 'chapter-1', mode: 'steady', energy: 0.7, sentenceLength: 'medium', density: 0.5 },
  { chapterId: 'chapter-2', mode: 'brisk', energy: 0.7, sentenceLength: 'medium', density: 0.6 },
  { chapterId: 'chapter-3', mode: 'fast', energy: 0.85, sentenceLength: 'short', density: 0.8 },
];

function makeReview(overrides: Partial<CreativeReview['scores']> & { passed?: boolean }): CreativeReview {
  return {
    schemaVersion: '1.0.0',
    blueprintId: 'script-1',
    scores: {
      curiosity: 0.4,
      emotionalConsistency: 0.8,
      retention: 0.8,
      pacing: 0.8,
      narrativeProgression: 0.8,
      revealTiming: 0.3,
      endingSatisfaction: 0.8,
      overall: 0.6,
      ...overrides,
    },
    issues: [],
    weakChapters: [],
    passed: overrides.passed ?? false,
    revision: 0,
  };
}

describe('reviseCreative', () => {
  it('runs until the review passes, bounded by maxRevisions', () => {
    let calls = 0;
    const result = reviseCreative({ blueprint: BLUEPRINT, plans: { emotions: EMOTIONS, pacing: PACING } }, {
      maxRevisions: 4,
      evaluate: () => {
        calls += 1;
        return calls >= 3 ? makeReview({ overall: 0.85, passed: true }) : makeReview({ overall: 0.55 });
      },
    });
    expect(calls).toBe(3);
    expect(result.revisions).toBe(2);
  });

  it('never exceeds maxRevisions', () => {
    const result = reviseCreative({ blueprint: BLUEPRINT, plans: { emotions: EMOTIONS, pacing: PACING } }, {
      maxRevisions: 2,
      evaluate: () => makeReview({ overall: 0.3 }),
    });
    expect(result.revisions).toBe(2);
  });

  it('retimes the reveal toward the back half', () => {
    const review = makeReview({ revealTiming: 0.2 });
    const context = applyCreativeRevision({ blueprint: BLUEPRINT, plans: { emotions: EMOTIONS, pacing: PACING } }, review);
    // weakest metric is revealTiming, so the reveal should move to chapter 2 (65% of 3)
    expect(context.blueprint.revealPlan.delayedReveals[0]?.payoffChapterId).toBe('chapter-2');
  });
});
