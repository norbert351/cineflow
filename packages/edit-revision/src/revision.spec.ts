import { describe, expect, it } from 'vitest';
import { editPlanSchema, type EditPlan } from '@cineflow/shared';
import { reviseEdit } from './revision.js';

function planWithIssues(issues: EditPlan['review']['issues']): EditPlan {
  const base: EditPlan = {
    schemaVersion: '1.0.0',
    editPlanId: 'edit-timeline-1-v1',
    timelineId: 'timeline-1',
    scriptId: 'script-1',
    editVersion: 1,
    sourceRefs: { scenePlan: '1.0.0', visualPlan: '1.0.0', timelinePlan: '1.0.0' },
    decisions: [
      { decisionId: 'dec-motion-sc1', type: 'motion', regionId: 'region-sc1', sceneId: 'sc1', reason: 'image hold needs subtle life', source: 'motion-director', priority: 0.5, confidence: 0.8, expectedEffect: 'subtle movement', dependencies: [], params: {} },
    ],
    rhythmMap: {
      metrics: { averageShotDurationMs: 10000, shotDurationVarianceMs: 0, cutFrequencyPerMin: 3.75, sceneCount: 3, sceneDensityPerMin: 5.6, narrationDensityWpm: 34, informationDensity: 0.2, visualChangeFrequencyPerMin: 3.75, emotionalIntensity: 0.5 },
      issues: [],
    },
    transitionMap: { entries: [] },
    motionMap: { entries: [
      { motionId: 'motion-sc1-ken-burns', regionId: 'region-sc1', sceneId: 'sc1', kind: 'ken-burns', startMs: 800, endMs: 10800, intensity: 0.3, reason: 'image hold needs subtle life', confidence: 0.8, params: {} },
    ] },
    attentionMap: { risks: [], predictedRetention: 0.9 },
    audioInteractionMap: { entries: [] },
    revisionHistory: { entries: [] },
    beats: [],
    boredomMetrics: { visualVariety: 0.9, assetNovelty: 0.9, shotVariety: 0.9, shotDurationVariance: 0.5, motionVariety: 0.9, audioVariety: 0.9, transitionVariety: 0.9, chapterProgression: 0.9, openingStrength: 0.9, repetitionRate: 0.1 },
    openingAlignment: { checked: true, passed: true, detail: 'fixture opening aligns', issues: [] },
    qualityScore: 0,
    confidence: 0,
    approvalStatus: 'pending',
    review: { schemaVersion: '1.0.0', editVersion: 1, scores: { narrationAlignment: 0.5, pacing: 0.5, rhythm: 0.5, visualDiversity: 0.5, continuity: 0.5, emotionalAlignment: 0.5, transitionQuality: 0.5, motionQuality: 0.5, attentionRisk: 0.5, effectDiscipline: 0.5, audioInteraction: 0.5, blueprintCompliance: 0.5, timelineIntegrity: 0.5 }, overall: 0.5, issues, passed: false, revision: 0 },
  };
  return editPlanSchema.parse(base);
}

describe('reviseEdit', () => {
  it('adds a graphic decision for narration without visual support', () => {
    const plan = planWithIssues([
      { id: 'i1', severity: 'high', metric: 'narrationAlignment', regionId: 'region-sc1', detail: 'narration without visual support' },
    ]);
    const result = reviseEdit(plan);
    const added = result.plan.decisions.find((decision) => decision.type === 'graphic');
    expect(added).toBeDefined();
    expect(added!.regionId).toBe('region-sc1');
    expect(added!.source).toContain('edit-revision');
    expect(result.applied).toBe(1);
    expect(result.plan.revisionHistory.entries).toHaveLength(1);
    const entry = result.plan.revisionHistory.entries[0]!;
    expect(entry.cause).toContain('without visual support');
    expect(entry.affectedRegionId).toBe('region-sc1');
    expect(entry.expectedImprovement.length).toBeGreaterThan(0);
  });

  it('emits a replace decision only from approved VisualPlan alternatives', () => {
    const plan = planWithIssues([
      { id: 'i1', severity: 'high', metric: 'visualDiversity', regionId: 'region-sc1', detail: 'repeated footage' },
    ]);
    const result = reviseEdit(plan, {
      visualPlan: {
        scenes: [
          { sceneId: 'sc1', alternativeAssets: [{ asset: { provider: 'pexels', providerItemId: 'a9' } }] },
        ],
      },
    });
    const replace = result.plan.decisions.find((decision) => decision.type === 'replace');
    expect(replace).toBeDefined();
    expect(replace!.params.asset).toBe('pexels:a9');
    expect(replace!.params.from).toBe('approved-visual-plan');
  });

  it('does not invent replacements when the VisualPlan has none', () => {
    const plan = planWithIssues([
      { id: 'i1', severity: 'high', metric: 'visualDiversity', regionId: 'region-sc1', detail: 'repeated footage' },
    ]);
    const result = reviseEdit(plan);
    expect(result.plan.decisions.some((decision) => decision.type === 'replace')).toBe(false);
  });

  it('re-times a weak transition with a cross-dissolve decision', () => {
    const plan = planWithIssues([
      { id: 'i1', severity: 'medium', metric: 'transitionQuality', regionId: 'region-sc1', detail: 'repeated pattern' },
    ]);
    const result = reviseEdit(plan);
    const transition = result.plan.decisions.find((decision) => decision.type === 'transition');
    expect(transition).toBeDefined();
    expect(transition!.params.transition).toBe('cross-dissolve');
  });

  it('adds ducking when audio interactions are missing', () => {
    const plan = planWithIssues([
      { id: 'i1', severity: 'medium', metric: 'audioInteraction', detail: 'no audio interactions planned' },
    ]);
    const result = reviseEdit(plan);
    const ducking = result.plan.decisions.find((decision) => decision.type === 'audio-ducking');
    expect(ducking).toBeDefined();
    expect(ducking!.params.reductionDb).toBe(6);
  });

  it('trims slow sections and holds rapid ones', () => {
    const slow = planWithIssues([
      { id: 'i1', severity: 'medium', metric: 'pacing', regionId: 'region-sc1', detail: 'slow section detected' },
    ]);
    const trim = reviseEdit(slow).plan.decisions.find((decision) => decision.type === 'trim');
    expect(trim).toBeDefined();
    expect(trim!.params.trimMs).toBeGreaterThan(0);

    const rapid = planWithIssues([
      { id: 'i1', severity: 'medium', metric: 'pacing', regionId: 'region-sc1', detail: 'rapid cuts detected' },
    ]);
    const hold = reviseEdit(rapid).plan.decisions.find((decision) => decision.type === 'hold');
    expect(hold).toBeDefined();
  });

  it('never duplicates decision ids across revision passes', () => {
    const plan = planWithIssues([
      { id: 'i1', severity: 'high', metric: 'narrationAlignment', regionId: 'region-sc1', detail: 'narration without visual support' },
    ]);
    const first = reviseEdit(plan);
    const second = reviseEdit({ ...first.plan, review: first.plan.review });
    const ids = second.plan.decisions.map((decision) => decision.decisionId);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('targets only the affected region', () => {
    const plan = planWithIssues([
      { id: 'i1', severity: 'high', metric: 'narrationAlignment', regionId: 'region-sc1', detail: 'narration without visual support' },
    ]);
    const result = reviseEdit(plan);
    const added = result.plan.decisions.filter((decision) => !plan.decisions.some((existing) => existing.decisionId === decision.decisionId));
    expect(added.length).toBeGreaterThan(0);
    expect(added.every((decision) => decision.regionId === 'region-sc1')).toBe(true);
  });
});
