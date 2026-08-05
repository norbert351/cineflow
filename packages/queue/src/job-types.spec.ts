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
    // render input contract is render-manifest.v1, the only registered input schema.
    const good = {
      schemaVersion: '1.0.0',
      template: 'documentary-16x9',
      output: { width: 1920, height: 1080, fps: 30 },
      scenes: [{ id: 's1', durationMs: 5000, transitionIn: 'fade', transitionOut: 'cut' }],
      timeline: [],
      assets: [{ id: 'a1', kind: 'video', objectKey: 'k' }],
      audioTracks: [],
      captions: [],
      graphics: [],
    };
    const parsed = validateStageInput('render', good);
    expect(parsed).toMatchObject({ template: 'documentary-16x9' });
    expect(parsed).toMatchObject({ output: { fps: 30, audioCodec: 'aac', audioBitrateKbps: 192, crf: 20 } });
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
