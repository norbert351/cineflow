import { describe, expect, it } from 'vitest';
import { editPlanSchema, type EditPlan } from '@cineflow/shared';
import { reviewEdit, SEVERITY_WEIGHT } from './review.js';

function editPlan(overrides: Partial<EditPlan> = {}): EditPlan {
  const base: EditPlan = {
    schemaVersion: '1.0.0',
    editPlanId: 'edit-timeline-1-v1',
    timelineId: 'timeline-1',
    scriptId: 'script-1',
    editVersion: 1,
    sourceRefs: { scenePlan: '1.0.0', visualPlan: '1.0.0', timelinePlan: '1.0.0' },
    decisions: [
      { decisionId: 'dec-transition-region-sc2-sc3', type: 'transition', regionId: 'region-sc2', reason: 'chapter boundary dissolve', source: 'transition-director', priority: 0.8, confidence: 0.9, expectedEffect: 'smooth chapter change', dependencies: [], params: { transition: 'cross-dissolve', durationMs: 600 } },
      { decisionId: 'dec-motion-sc1', type: 'motion', regionId: 'region-sc1', sceneId: 'sc1', reason: 'image hold needs subtle life', source: 'motion-director', priority: 0.5, confidence: 0.8, expectedEffect: 'subtle movement', dependencies: [], params: {} },
      { decisionId: 'dec-audio-sc2', type: 'audio-ducking', regionId: 'region-sc2', sceneId: 'sc2', reason: 'music ducks under narration', source: 'audio-planner', priority: 0.5, confidence: 0.9, expectedEffect: 'clear voiceover', dependencies: [], params: {} },
    ],
    rhythmMap: {
      metrics: { averageShotDurationMs: 10000, shotDurationVarianceMs: 0, cutFrequencyPerMin: 3.75, sceneCount: 3, sceneDensityPerMin: 5.6, narrationDensityWpm: 34, informationDensity: 0.2, visualChangeFrequencyPerMin: 3.75, emotionalIntensity: 0.5 },
      issues: [],
    },
    transitionMap: { entries: [
      { transitionId: 'transition-sc1-sc2', regionId: 'region-sc2', fromSceneId: 'sc1', toSceneId: 'sc2', type: 'cross-dissolve', durationMs: 600, reason: 'chapter boundary', confidence: 0.9, patternVariant: 0 },
      { transitionId: 'transition-sc2-sc3', regionId: 'region-sc3', fromSceneId: 'sc2', toSceneId: 'sc3', type: 'hard-cut', durationMs: 0, reason: 'continuous narration', confidence: 0.9, patternVariant: 0 },
    ] },
    motionMap: { entries: [
      { motionId: 'motion-sc1-ken-burns', regionId: 'region-sc1', sceneId: 'sc1', kind: 'ken-burns', startMs: 800, endMs: 10800, intensity: 0.3, reason: 'image hold needs subtle life', confidence: 0.8, params: {} },
      { motionId: 'motion-sc2-zoom', regionId: 'region-sc2', sceneId: 'sc2', kind: 'zoom', startMs: 10800, endMs: 20800, intensity: 0.6, reason: 'camera language calls for a push', confidence: 0.8, params: {} },
    ] },
    attentionMap: { risks: [], predictedRetention: 0.95 },
    audioInteractionMap: { entries: [
      { interactionId: 'audio-sc2-duck', kind: 'voiceover-ducking', regionId: 'region-sc2', sceneId: 'sc2', startMs: 10800, endMs: 15000, reason: 'music ducks under narration', confidence: 0.9, params: {} },
      { interactionId: 'audio-sc1-ambient', kind: 'ambient-layer', regionId: 'region-sc1', sceneId: 'sc1', startMs: 800, endMs: 10800, reason: 'ambient layer keeps the scene from feeling empty', confidence: 0.7, params: {} },
    ] },
    revisionHistory: { entries: [] },
    beats: [],
    boredomMetrics: { visualVariety: 0.9, assetNovelty: 0.9, shotVariety: 0.9, shotDurationVariance: 0.5, motionVariety: 0.9, audioVariety: 0.9, transitionVariety: 0.9, chapterProgression: 0.9, openingStrength: 0.9, repetitionRate: 0.1 },
    openingAlignment: { checked: true, passed: true, detail: 'fixture opening aligns', issues: [] },
    qualityScore: 0,
    confidence: 0,
    approvalStatus: 'pending',
    review: { schemaVersion: '1.0.0', editVersion: 1, scores: { narrationAlignment: 1, pacing: 1, rhythm: 1, visualDiversity: 1, continuity: 1, emotionalAlignment: 1, transitionQuality: 1, motionQuality: 1, attentionRisk: 1, effectDiscipline: 1, audioInteraction: 1, blueprintCompliance: 1, timelineIntegrity: 1 }, overall: 1, issues: [], passed: true, revision: 0 },
  };
  return editPlanSchema.parse({ ...base, ...overrides });
}

describe('reviewEdit', () => {
  it('approves a clean edit', () => {
    const review = reviewEdit(editPlan());
    expect(review.passed).toBe(true);
    expect(review.overall).toBeGreaterThanOrEqual(0.8);
    for (const metric of Object.keys(review.scores)) {
      expect(review.scores[metric as keyof typeof review.scores]).toBeGreaterThan(0.5);
    }
  });

  it('reports all 13 metrics', () => {
    const review = reviewEdit(editPlan());
    expect(Object.keys(review.scores)).toHaveLength(13);
    expect(Object.keys(SEVERITY_WEIGHT)).toEqual(['low', 'medium', 'high', 'critical']);
  });

  it('blocks approval on high attention risk', () => {
    const plan = editPlan({
      attentionMap: {
        risks: [
          { riskId: 'risk-1', kind: 'weak-visual-change', level: 'high', regionId: 'region-sc2', sceneId: 'sc2', startMs: 10800, endMs: 20800, dropOffLikelihood: 0.5, detail: 'repeats the previous scene asset', recommendation: 'replace' },
        ],
        predictedRetention: 0.4,
      },
    });
    const review = reviewEdit(plan);
    expect(review.issues.some((issue) => issue.severity === 'high')).toBe(true);
    expect(review.passed).toBe(false);
  });

  it('blocks approval on critical issues regardless of score', () => {
    const plan = editPlan({
      attentionMap: {
        risks: [
          { riskId: 'risk-1', kind: 'narration-without-visual-support', level: 'critical', regionId: 'region-sc1', sceneId: 'sc1', startMs: 800, endMs: 10800, dropOffLikelihood: 0.9, detail: 'critical drop-off point', recommendation: 'fix' },
        ],
        predictedRetention: 0.2,
      },
    });
    const review = reviewEdit(plan);
    expect(review.issues.some((issue) => issue.severity === 'critical')).toBe(true);
    expect(review.passed).toBe(false);
  });

  it('flags missing transition coverage as high', () => {
    const plan = editPlan({ transitionMap: { entries: [] } });
    const review = reviewEdit(plan);
    expect(review.issues.some((issue) => issue.severity === 'high' && issue.metric === 'timelineIntegrity')).toBe(true);
    expect(review.passed).toBe(false);
  });

  it('flags repeated non-cut transition patterns', () => {
    const entries = [0, 1, 2].map((i) => ({
      transitionId: `t${i}`,
      regionId: `region-sc${i + 1}`,
      fromSceneId: `sc${i}`,
      toSceneId: `sc${i + 1}`,
      type: 'cross-dissolve' as const,
      durationMs: 600,
      reason: 'chapter boundary',
      confidence: 0.9,
      patternVariant: i,
    }));
    const plan = editPlan({ transitionMap: { entries } });
    const review = reviewEdit(plan);
    expect(review.issues.some((issue) => issue.metric === 'transitionQuality')).toBe(true);
  });

  it('honors the pass threshold', () => {
    const review = reviewEdit(editPlan(), { passThreshold: 0.99 });
    expect(review.passed).toBe(false);
  });
});
