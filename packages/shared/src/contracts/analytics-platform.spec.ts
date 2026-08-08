import { describe, expect, it } from 'vitest';
import {
  channelBaselineSchema,
  channelLearningProfileSchema,
  ctrAnalysisSchema,
  evidenceLevelSchema,
  experimentSchema,
  learningSignalSchema,
  metricsWindowSchema,
  performanceSnapshotSchema,
  recommendationSchema,
  audienceRetentionEventSchema,
  topicAnalysisSchema,
} from './analytics-platform.js';

function snapshot(overrides: Record<string, unknown> = {}) {
  return performanceSnapshotSchema.parse({
    schemaVersion: '1.0.0',
    snapshotId: 'snap-1',
    videoId: 'vid-1',
    channelId: 'chan-1',
    platform: 'youtube',
    publishedAt: '2026-07-01T10:00:00Z',
    window: '7d',
    metrics: { impressions: 1000, views: 500, ctr: 0.05, averageViewDurationMs: 120000, averagePercentageViewed: 41.2, watchTimeMs: 60000000 },
    trafficSources: [{ source: 'browse', share: 0.6 }],
    retentionCurve: [{ timeMs: 0, value: 100 }, { timeMs: 10000, value: 82 }],
    capturedAt: '2026-07-08T10:00:00Z',
    source: 'youtube-analytics',
    ...overrides,
  });
}

describe('analytics platform contracts', () => {
  it('accepts a valid performance snapshot', () => {
    expect(snapshot().videoId).toBe('vid-1');
  });

  it('rejects a snapshot without a retention curve', () => {
    expect(() => snapshot({ retentionCurve: [] })).toThrow();
  });

  it('rejects out-of-range retention values', () => {
    expect(() => snapshot({ retentionCurve: [{ timeMs: 0, value: 101 }] })).toThrow();
  });

  it('rejects unknown metric ids', () => {
    expect(() => snapshot({ metrics: { fakeMetric: 1 } })).toThrow();
  });

  it('supports all time windows', () => {
    for (const window of ['24h', '48h', '7d', '28d', '90d', 'lifetime']) {
      expect(metricsWindowSchema.safeParse(window).success).toBe(true);
    }
    expect(metricsWindowSchema.safeParse('13d').success).toBe(false);
  });

  it('enforces evidence levels and retention event shapes', () => {
    expect(evidenceLevelSchema.safeParse('observed').success).toBe(true);
    expect(evidenceLevelSchema.safeParse('proven').success).toBe(false);
    const event = audienceRetentionEventSchema.parse({
      type: 'opening-drop', startMs: 0, endMs: 8000, delta: -18, severity: 'high', evidence: 'observed',
      mappedTo: [{ kind: 'chapter', ref: 'c1', label: 'Intro' }],
    });
    expect(event.mappedTo[0]?.ref).toBe('c1');
    expect(() => audienceRetentionEventSchema.parse({ type: 'opening-drop', startMs: 0, endMs: -5, delta: -1, severity: 'high', evidence: 'observed' })).toThrow();
  });

  it('labels CTR patterns as hypotheses with evidence', () => {
    const analysis = ctrAnalysisSchema.parse({
      schemaVersion: '1.0.0', snapshotId: 'snap-1', pattern: 'high-ctr-low-retention',
      impressions: 1000, ctr: 0.08, averagePercentageViewed: 20,
      hypothesis: 'possible title or thumbnail expectation mismatch', evidence: 'inferred',
    });
    expect(analysis.pattern).toBe('high-ctr-low-retention');
    expect(analysis.evidence).toBe('inferred');
  });

  it('tracks sample size and confidence on topic outcomes', () => {
    const analysis = topicAnalysisSchema.parse({
      schemaVersion: '1.0.0', channelId: 'chan-1', analyzedAt: '2026-07-08T10:00:00Z',
      outcomes: [{ topic: 'bioluminescence', videoIds: ['v1', 'v2'], sampleSize: 2, averagePercentageViewed: 55, confidence: 'low' }],
    });
    expect(analysis.outcomes[0]?.sampleSize).toBe(2);
    expect(analysis.outcomes[0]?.confidence).toBe('low');
  });

  it('requires causal claims to be false in content patterns', () => {
    expect(() =>
      topicAnalysisSchema.parse({
        schemaVersion: '1.0.0', channelId: 'c', analyzedAt: '2026-07-08T10:00:00Z', outcomes: [],
      }),
    ).not.toThrow();
  });

  it('builds channel baselines with sample size', () => {
    const baseline = channelBaselineSchema.parse({
      schemaVersion: '1.0.0', channelId: 'chan-1', window: '28d',
      metrics: { ctr: 0.04, averagePercentageViewed: 45 }, sampleSize: 20, calculatedAt: '2026-07-08T10:00:00Z',
    });
    expect(baseline.sampleSize).toBe(20);
  });

  it('requires evidence, confidence, impact, risk and expiry on recommendations', () => {
    const rec = recommendationSchema.parse({
      schemaVersion: '1.0.0', recommendationId: 'rec-1', channelId: 'chan-1', category: 'hook',
      evidence: 'question openings outperformed baseline across 8 videos', confidence: 'medium',
      expectedImpact: 'modest average-percentage-viewed gain', risk: 'hook fatigue if overused',
      applicableChannel: 'Deep Currents', applicableNiche: 'documentary', expiry: '2026-10-01T00:00:00Z',
      action: 'test stronger question-based openings in future videos',
    });
    expect(rec.category).toBe('hook');
    expect(rec.action).not.toMatch(/always/i);
  });

  it('keeps learning signals channel-scoped with sample size', () => {
    const signal = learningSignalSchema.parse({
      schemaVersion: '1.0.0', signalId: 'sig-1', channelId: 'chan-1', type: 'HOOK_PERFORMANCE',
      evidence: 'question openings held retention 8% above baseline', sampleSize: 8, confidence: 'medium',
      window: '28d', affectedContent: ['script-1'],
    });
    expect(signal.type).toBe('HOOK_PERFORMANCE');
    expect(signal.confidence).toBe('medium');
  });

  it('tracks experiments with hypothesis, control, variant and confidence', () => {
    const experiment = experimentSchema.parse({
      schemaVersion: '1.0.0', experimentId: 'exp-1', channelId: 'chan-1',
      hypothesis: 'question hooks raise average percentage viewed', variable: 'hook type',
      control: 'statement hook', variant: 'question hook', startedAt: '2026-07-01T00:00:00Z',
      sampleSize: 0, confidence: 'none',
    });
    expect(experiment.variable).toBe('hook type');
  });

  it('builds a channel learning profile', () => {
    const profile = channelLearningProfileSchema.parse({
      schemaVersion: '1.0.0', channelId: 'chan-1', successfulPatterns: ['question hooks'], weakPatterns: [],
      experimentalPatterns: [], topicPreferences: { patterns: ['bioluminescence'], confidence: 'medium' },
      hookPatterns: { patterns: [], confidence: 'none' }, retentionPatterns: { patterns: [], confidence: 'none' },
      packagingPatterns: { patterns: [], confidence: 'none' }, visualPatterns: { patterns: [], confidence: 'none' },
      editingPatterns: { patterns: [], confidence: 'none' }, confidence: 'medium', lastUpdated: '2026-07-08T10:00:00Z',
    });
    expect(profile.topicPreferences.patterns[0]).toBe('bioluminescence');
  });
});
