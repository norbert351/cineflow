import { describe, expect, it } from 'vitest';
import { analyzeCtr, classifyCtrPattern, ctrSummary } from './ctr.js';
import { makeSnapshot } from '@cineflow/performance';

function snapshotWith(metrics: Record<string, number>) {
  return makeSnapshot({
    snapshotId: 'ctr-1', videoId: 'v1', channelId: 'chan-a', platform: 'youtube',
    publishedAt: '2026-06-01T10:00:00Z', window: '28d', metrics,
    retentionCurve: [{ timeMs: 0, value: 100 }],
    capturedAt: '2026-06-28T10:00:00Z', source: 'spec',
  });
}

describe('ctr analysis', () => {
  it('never evaluates CTR in isolation: tiny impressions produce no pattern', () => {
    expect(classifyCtrPattern(snapshotWith({ impressions: 10, views: 5, ctr: 0.5, averagePercentageViewed: 90 }))).toBeUndefined();
  });

  it('requires retention to classify', () => {
    expect(classifyCtrPattern(snapshotWith({ impressions: 10_000, views: 500, ctr: 0.05 }))).toBeUndefined();
  });

  it('classifies all four quadrants as hypotheses', () => {
    const highCtr = 0.09;
    const lowCtr = 0.03;
    const highRet = 62;
    const lowRet = 20;
    expect(classifyCtrPattern(snapshotWith({ impressions: 50_000, views: 4500, ctr: highCtr, averagePercentageViewed: lowRet }))).toBe('high-ctr-low-retention');
    expect(classifyCtrPattern(snapshotWith({ impressions: 50_000, views: 1500, ctr: lowCtr, averagePercentageViewed: highRet }))).toBe('low-ctr-high-retention');
    expect(classifyCtrPattern(snapshotWith({ impressions: 50_000, views: 4500, ctr: highCtr, averagePercentageViewed: highRet }))).toBe('high-ctr-high-retention');
    expect(classifyCtrPattern(snapshotWith({ impressions: 50_000, views: 1500, ctr: lowCtr, averagePercentageViewed: lowRet }))).toBe('low-ctr-low-retention');
  });

  it('labels the mismatch pattern as a hypothesis, not a fact', () => {
    const analysis = analyzeCtr(snapshotWith({ impressions: 50_000, views: 4500, ctr: 0.09, averagePercentageViewed: 20 }));
    expect(analysis?.pattern).toBe('high-ctr-low-retention');
    expect(analysis?.evidence).toBe('inferred');
    expect(analysis?.hypothesis).toContain('expectation mismatch');
  });

  it('summarizes CTR only alongside impressions', () => {
    const summary = ctrSummary([snapshotWith({ impressions: 50_000, views: 4500, ctr: 0.09, averagePercentageViewed: 62 })]);
    expect(summary[0]?.impressions).toBe(50_000);
    expect(summary[0]?.pattern).toBe('high-ctr-high-retention');
  });
});
