import { describe, expect, it } from 'vitest';
import { editPlanSchema, type EditPlan } from '@cineflow/shared';
import { reviewEdit } from './review.js';

/**
 * Editorial intelligence regression suite (professional editor phase).
 * Each test reproduces a REAL failure class found in production and asserts
 * the actual intended behavior: the editorial gates (boredom metrics, opening
 * alignment, narration alignment, sound design) fire on the defect and the
 * plan cannot be approved while it persists. These are behavior tests, not
 * implementation-detail assertions.
 */

function editPlan(overrides: Partial<EditPlan> = {}): EditPlan {
  const base: EditPlan = {
    schemaVersion: '1.0.0',
    editPlanId: 'edit-regression-v1',
    timelineId: 'timeline-1',
    scriptId: 'script-1',
    editVersion: 1,
    sourceRefs: { scenePlan: '1.0.0', visualPlan: '1.0.0', timelinePlan: '1.0.0' },
    decisions: [
      { decisionId: 'dec-1', type: 'transition', regionId: 'region-sc2', reason: 'chapter boundary dissolve', source: 'transition-director', priority: 0.8, confidence: 0.9, expectedEffect: 'smooth change', dependencies: [], params: {} },
      { decisionId: 'dec-2', type: 'motion', regionId: 'region-sc1', sceneId: 'sc1', reason: 'image hold needs subtle life', source: 'motion-director', priority: 0.5, confidence: 0.8, expectedEffect: 'subtle movement', dependencies: [], params: {} },
    ],
    rhythmMap: {
      metrics: { averageShotDurationMs: 3500, shotDurationVarianceMs: 1200, cutFrequencyPerMin: 12, sceneCount: 3, sceneDensityPerMin: 8, narrationDensityWpm: 110, informationDensity: 0.4, visualChangeFrequencyPerMin: 12, emotionalIntensity: 0.6 },
      issues: [],
    },
    transitionMap: { entries: [
      { transitionId: 't1', regionId: 'region-sc2', fromSceneId: 'sc1', toSceneId: 'sc2', type: 'hard-cut', durationMs: 0, reason: 'beat change', confidence: 0.9, patternVariant: 0 },
      { transitionId: 't2', regionId: 'region-sc3', fromSceneId: 'sc2', toSceneId: 'sc3', type: 'hard-cut', durationMs: 0, reason: 'beat change', confidence: 0.9, patternVariant: 0 },
    ] },
    motionMap: { entries: [
      { motionId: 'm1', regionId: 'region-sc1', sceneId: 'sc1', kind: 'ken-burns', startMs: 0, endMs: 3000, intensity: 0.3, reason: 'subtle life', confidence: 0.8, params: {} },
    ] },
    attentionMap: { risks: [], predictedRetention: 0.9 },
    audioInteractionMap: { entries: [
      { interactionId: 'a1', kind: 'voiceover-ducking', regionId: 'region-sc2', sceneId: 'sc2', startMs: 3000, endMs: 9000, reason: 'music ducks under narration', confidence: 0.9, params: {} },
    ] },
    revisionHistory: { entries: [] },
    beats: [],
    boredomMetrics: { visualVariety: 0.9, assetNovelty: 0.95, shotVariety: 0.9, shotDurationVariance: 0.6, motionVariety: 0.9, audioVariety: 0.9, transitionVariety: 0.9, chapterProgression: 0.9, openingStrength: 0.9, repetitionRate: 0.05 },
    openingAlignment: { checked: true, passed: true, detail: 'opening aligns', issues: [] },
    qualityScore: 0,
    confidence: 0,
    approvalStatus: 'pending',
    review: { schemaVersion: '1.0.0', editVersion: 1, scores: { narrationAlignment: 1, pacing: 1, rhythm: 1, visualDiversity: 1, continuity: 1, emotionalAlignment: 1, transitionQuality: 1, motionQuality: 1, attentionRisk: 1, effectDiscipline: 1, audioInteraction: 1, blueprintCompliance: 1, timelineIntegrity: 1 }, overall: 1, issues: [], passed: true, revision: 0 },
  };
  return editPlanSchema.parse({ ...base, ...overrides });
}

describe('editorial regression: narration and visual alignment', () => {
  it('REGRESSION #1: a narration/visual mismatch must fail the review, not pass silently', () => {
    const plan = editPlan({
      attentionMap: {
        risks: [
          { riskId: 'r1', kind: 'visual-narration-mismatch', level: 'high', regionId: 'region-sc1', sceneId: 'sc1', startMs: 0, endMs: 3000, dropOffLikelihood: 0.6, detail: 'narration describes hunting behavior but the visual shows a calm reef', recommendation: 'replace the visual' },
        ],
        predictedRetention: 0.5,
      },
    });
    const review = reviewEdit(plan);
    expect(review.issues.some((issue) => issue.metric === 'narrationAlignment' && issue.severity === 'high')).toBe(true);
    expect(review.passed).toBe(false);
  });

  it('REGRESSION #11: an opening whose first visual does not support the hook cannot be approved', () => {
    const plan = editPlan({
      openingAlignment: {
        checked: true,
        passed: false,
        firstVisualChangeMs: 9000,
        hookNarrationStartMs: 500,
        hookNarrationText: 'shark-1',
        firstBeatVisualPurpose: 'generic ocean surface b-roll',
        detail: 'the opening visual is not tied to the hook',
        issues: ['the first scene asset scores 3/10 on narration alignment; the opening visual does not support the hook'],
      },
    });
    const review = reviewEdit(plan);
    expect(review.issues.some((issue) => issue.metric === 'narrationAlignment' && issue.detail.includes('opening alignment'))).toBe(true);
    expect(review.passed).toBe(false);
  });
});

describe('editorial regression: asset reuse and visual variety', () => {
  it('REGRESSION #2: excessive asset reuse triggers a reuse violation that blocks approval', () => {
    const plan = editPlan({
      boredomMetrics: { visualVariety: 0.8, assetNovelty: 0.2, shotVariety: 0.8, shotDurationVariance: 0.6, motionVariety: 0.8, audioVariety: 0.8, transitionVariety: 0.8, chapterProgression: 0.8, openingStrength: 0.8, repetitionRate: 0.8 },
    });
    const review = reviewEdit(plan);
    expect(review.issues.some((issue) => issue.metric === 'visualDiversity' && issue.severity === 'high' && issue.detail.includes('asset novelty'))).toBe(true);
    expect(review.passed).toBe(false);
  });

  it('REGRESSION #3: generic topic overlap must not be reported as strong semantic alignment', () => {
    // A video about shark hunting whose visual plan only proves the generic
    // topic ("ocean") is still a mismatch: the review must NOT see this as a
    // well-aligned narration. The plan carries the measurable mismatch the
    // same way the real director does: as an attention risk of the
    // visual-narration-mismatch kind, flagged on the specific beat.
    const plan = editPlan({
      attentionMap: {
        risks: [
          { riskId: 'r1', kind: 'visual-narration-mismatch', level: 'medium', regionId: 'region-sc2', sceneId: 'sc2', startMs: 3000, endMs: 6000, dropOffLikelihood: 0.5, detail: 'the visual only matches the generic topic, not the specific narration beat', recommendation: 'pick a subject-specific visual' },
        ],
        predictedRetention: 0.6,
      },
    });
    const review = reviewEdit(plan);
    // The mismatch lowers the narration alignment score below the perfect
    // 1.0: generic topic overlap does not auto-pass semantic alignment.
    expect(review.scores.narrationAlignment).toBeLessThan(1);
    expect(review.issues.some((issue) => issue.metric === 'narrationAlignment' && issue.detail.includes('generic topic'))).toBe(true);
  });
});

describe('editorial regression: retention and pacing', () => {
  it('REGRESSION #4: a long static shot during important narration triggers a boredom/retention revision', () => {
    // The hook (first beat) is the most important narration: a long static
    // opening shot and uniform shot lengths both read as boredom risk. The
    // opening-strength gate is HIGH and blocks approval.
    const plan = editPlan({
      boredomMetrics: { visualVariety: 0.9, assetNovelty: 0.95, shotVariety: 0.9, shotDurationVariance: 0.1, motionVariety: 0.9, audioVariety: 0.9, transitionVariety: 0.9, chapterProgression: 0.9, openingStrength: 0.3, repetitionRate: 0.05 },
    });
    const review = reviewEdit(plan);
    expect(review.issues.some((issue) => issue.metric === 'attentionRisk' && issue.detail.includes('opening strength'))).toBe(true);
    expect(review.issues.some((issue) => issue.metric === 'rhythm' && issue.detail.includes('shot duration variance'))).toBe(true);
    expect(review.passed).toBe(false);
  });

  it('REGRESSION #13: a chapter that opens with the same visual as the previous chapter ended triggers review', () => {
    const plan = editPlan({
      boredomMetrics: { visualVariety: 0.9, assetNovelty: 0.95, shotVariety: 0.9, shotDurationVariance: 0.6, motionVariety: 0.9, audioVariety: 0.9, transitionVariety: 0.9, chapterProgression: 0.2, openingStrength: 0.9, repetitionRate: 0.05 },
    });
    const review = reviewEdit(plan);
    expect(review.issues.some((issue) => issue.metric === 'pacing' && issue.detail.includes('chapter progression'))).toBe(true);
  });
});

describe('editorial regression: transitions and sound design', () => {
  it('REGRESSION #5: decorative transition abuse triggers a creative issue', () => {
    const entries = [0, 1, 2].map((i) => ({
      transitionId: `t${i}`,
      regionId: `region-sc${i + 1}`,
      fromSceneId: `sc${i}`,
      toSceneId: `sc${i + 1}`,
      type: 'cross-dissolve' as const,
      durationMs: 900,
      reason: 'decorative effect',
      confidence: 0.9,
      patternVariant: i,
    }));
    const plan = editPlan({ transitionMap: { entries } });
    const review = reviewEdit(plan);
    expect(review.issues.some((issue) => issue.metric === 'transitionQuality')).toBe(true);
  });

  it('REGRESSION #6: action-heavy sequences without sound design trigger review', () => {
    const plan = editPlan({ audioInteractionMap: { entries: [] } });
    const review = reviewEdit(plan);
    expect(review.issues.some((issue) => issue.metric === 'audioInteraction' && issue.detail.includes('no audio interactions'))).toBe(true);
  });

  it('REGRESSION #12: a repetitive sfx/music pattern triggers review', () => {
    const plan = editPlan({
      boredomMetrics: { visualVariety: 0.9, assetNovelty: 0.95, shotVariety: 0.9, shotDurationVariance: 0.6, motionVariety: 0.9, audioVariety: 0.2, transitionVariety: 0.9, chapterProgression: 0.9, openingStrength: 0.9, repetitionRate: 0.05 },
    });
    const review = reviewEdit(plan);
    expect(review.issues.some((issue) => issue.metric === 'audioInteraction' && issue.detail.includes('audio variety'))).toBe(true);
  });
});
