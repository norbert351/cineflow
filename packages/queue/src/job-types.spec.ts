import { describe, expect, it } from 'vitest';
import {
  assertDlqEntry,
  assertStageJobData,
  buildStageJobData,
  dlqEntryIdFor,
  jobIdFor,
  validateStageInput,
} from './job-types.js';

const BUDGET = { maxTokens: 40000, maxCostUsd: 0.2 };

describe('job types', () => {
  it('builds deterministic job ids in the documented format', () => {
    expect(jobIdFor('01J8K2MN01', 'visual-planning', 2)).toBe('prod:01J8K2MN01:visual-planning:2');
  });

  it('validates registered input contracts at enqueue time', () => {
    // render input contract is edit-planning-output.v1, the only registered input schema.
    const good = {
      schemaVersion: '1.0.0',
      editPlanId: 'edit-timeline-1-v1',
      timelineId: 'timeline-1',
      scriptId: 'script-1',
      editVersion: 1,
      sourceRefs: { scenePlan: '1.0.0', visualPlan: '1.0.0', timelinePlan: '1.0.0' },
      decisions: [],
      rhythmMap: {
        metrics: { averageShotDurationMs: 5000, shotDurationVarianceMs: 0, cutFrequencyPerMin: 12, sceneCount: 2, sceneDensityPerMin: 24, narrationDensityWpm: 100, informationDensity: 0.4, visualChangeFrequencyPerMin: 12, emotionalIntensity: 0.5 },
        issues: [],
      },
      transitionMap: { entries: [] },
      motionMap: { entries: [] },
      attentionMap: { risks: [], predictedRetention: 0.9 },
      audioInteractionMap: { entries: [] },
      revisionHistory: { entries: [] },
      beats: [],
      boredomMetrics: { visualVariety: 0.9, assetNovelty: 0.9, shotVariety: 0.9, shotDurationVariance: 0.5, motionVariety: 0.9, audioVariety: 0.9, transitionVariety: 0.9, chapterProgression: 0.9, openingStrength: 0.9, repetitionRate: 0.1 },
      openingAlignment: { checked: true, passed: true, detail: 'fixture opening aligns', issues: [] },
      qualityScore: 0.9,
      confidence: 0.9,
      approvalStatus: 'approved',
      review: {
        schemaVersion: '1.0.0',
        editVersion: 1,
        scores: { narrationAlignment: 1, pacing: 1, rhythm: 1, visualDiversity: 1, continuity: 1, emotionalAlignment: 1, transitionQuality: 1, motionQuality: 1, attentionRisk: 1, effectDiscipline: 1, audioInteraction: 1, blueprintCompliance: 1, timelineIntegrity: 1 },
        overall: 1,
        issues: [],
        passed: true,
        revision: 0,
      },
    };
    const parsed = validateStageInput('render', good);
    expect(parsed).toMatchObject({ editPlanId: 'edit-timeline-1-v1' });
    expect(() => validateStageInput('render', { template: 42 })).toThrow(/failed contract/);
  });

  it('passes through declared-but-unregistered input contracts', () => {
    expect(validateStageInput('research', { anything: true })).toEqual({ anything: true });
  });

  it('rejects unknown stages', () => {
    expect(() => validateStageInput('ghost', {})).toThrow(/no queue registered/);
  });

  it('buildStageJobData is the only constructor and always validates', () => {
    const data = buildStageJobData({
      productionId: 'prod_01',
      stage: 'research',
      runIndex: 0,
      payload: { brief: 'deep currents' },
      budget: BUDGET,
    });
    expect(data.stage).toBe('research');
    expect(data.runIndex).toBe(0);
    expect(data.revision).toBe(0);
    expect(data.input.envelope.contract).toBe('research.v1');
    expect(data.input.envelope.stage).toBe('research');
    expect(assertStageJobData(data)).toEqual(data);
  });

  it('stamps the canonical agent on pipeline stage envelopes', () => {
    const data = buildStageJobData({
      productionId: 'prod_01',
      stage: 'visual-planning',
      runIndex: 1,
      revision: 2,
      payload: {},
      budget: BUDGET,
    });
    expect(data.input.envelope.agent).toBe('visual-director');
    expect(data.revision).toBe(2);
  });

  it('rejects unknown stages at build time', () => {
    expect(() =>
      buildStageJobData({
        productionId: 'p',
        stage: 'ghost',
        runIndex: 0,
        payload: {},
        budget: BUDGET,
      }),
    ).toThrow();
  });

  it('dlq entry ids collapse re-moves of the same job', () => {
    expect(dlqEntryIdFor('q.research', 'prod:x:research:0')).toBe('dlq:q.research:prod:x:research:0');
  });

  it('asserts dlq entries strictly', () => {
    const entry = {
      originalQueue: 'q.research',
      originalJobId: 'prod:x:research:0',
      error: { code: 'SCHEMA_OUTPUT_INVALID', message: 'bad', retryable: false },
      failedAt: '2026-08-05T00:00:00.000Z',
      payload: { x: 1 },
    };
    expect(assertDlqEntry(entry).originalQueue).toBe('q.research');
    expect(() => assertDlqEntry({ ...entry, error: { code: 'x' } })).toThrow();
  });
});
