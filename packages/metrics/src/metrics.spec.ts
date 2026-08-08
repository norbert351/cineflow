import { describe, expect, it } from 'vitest';
import { comparisonLabel, deriveCtr, deriveEngagementRate, mean, median, outliers, standardDeviation, validateMetrics, windowCompatible, withDerivedMetrics } from './metrics.js';

describe('metrics', () => {
  it('derives CTR from views and impressions', () => {
    expect(deriveCtr({ impressions: 1000, views: 50 })).toBe(0.05);
    expect(deriveCtr({ impressions: 0, views: 50 })).toBeUndefined();
    expect(deriveCtr({ impressions: 1000 })).toBeUndefined();
  });

  it('derives engagement rate without fabricating zeros', () => {
    expect(deriveEngagementRate({ views: 100, likes: 5, comments: 2, shares: 1 })).toBe(0.08);
    expect(deriveEngagementRate({ views: 100 })).toBe(0);
    expect(deriveEngagementRate({})).toBeUndefined();
  });

  it('fills derived metrics into snapshots', () => {
    const filled = withDerivedMetrics({ impressions: 1000, views: 50 });
    expect(filled.ctr).toBe(0.05);
    expect(filled.engagementRate).toBe(0);
  });

  it('validates ranges and unknown ids', () => {
    expect(validateMetrics({ impressions: -1 })[0]?.metric).toBe('impressions');
    expect(validateMetrics({ ctr: 1.5 })[0]?.metric).toBe('ctr');
    expect(validateMetrics({ fake: 1 })[0]?.metric).toBe('fake');
    expect(validateMetrics({ impressions: 100 })).toEqual([]);
  });

  it('labels window compatibility', () => {
    expect(windowCompatible('28d', '28d')).toBe(true);
    expect(windowCompatible('7d', '28d')).toBe(true);
    expect(windowCompatible('28d', '7d')).toBe(false);
    expect(() => comparisonLabel('28d', '7d')).toThrow(/incompatible/);
    expect(comparisonLabel('7d', '28d')).toContain('labeled');
  });

  it('computes descriptive statistics', () => {
    expect(mean([1, 2, 3])).toBe(2);
    expect(mean([])).toBeUndefined();
    expect(median([1, 2, 3, 4])).toBe(2.5);
    expect(standardDeviation([1, 2])).toBeCloseTo(0.707, 2);
    expect(standardDeviation([1])).toBeUndefined();
  });

  it('flags outliers robustly', () => {
    expect(outliers([10, 11, 10, 12, 10, 11, 10, 12, 100])).toContain(100);
    expect(outliers([1, 2, 3])).toEqual([]);
  });
});
