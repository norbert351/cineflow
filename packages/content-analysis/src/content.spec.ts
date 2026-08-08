import { describe, expect, it } from 'vitest';
import { analyzeContentPatterns, outcomeByFeature, pearson } from './content.js';
import { makeSnapshot } from '@cineflow/performance';

function snapshot(id: string, retention: number) {
  return makeSnapshot({
    snapshotId: id, videoId: `v-${id}`, channelId: 'chan-a', platform: 'youtube',
    publishedAt: '2026-06-01T10:00:00Z', window: '28d',
    metrics: { impressions: 1000, views: 100, averagePercentageViewed: retention },
    retentionCurve: [{ timeMs: 0, value: 100 }],
    capturedAt: '2026-06-28T10:00:00Z', source: 'spec',
  });
}

describe('content pattern analysis', () => {
  it('computes correlations but never causation', () => {
    const videos = [
      ...Array.from({ length: 8 }, (_, i) => snapshot(`q${i}`, 60 + i)),
      ...Array.from({ length: 8 }, (_, i) => snapshot(`s${i}`, 30 + i)),
    ];
    const analysis = analyzeContentPatterns(
      videos,
      (s) => ({ videoId: s.videoId, features: { hookType: s.videoId.startsWith('v-q') ? 'question' : 'statement' } }),
      undefined,
      { minSampleSize: 5 },
    );
    const hookPattern = analysis.patterns.find((p) => p.feature === 'hookType');
    expect(hookPattern).toBeDefined();
    expect(hookPattern?.causalClaim).toBe(false);
    expect(hookPattern?.sampleSize).toBe(16);
    expect(hookPattern?.note).toContain('not causation');
  });

  it('refuses correlations on tiny samples', () => {
    const videos = [snapshot('a', 60), snapshot('b', 50)];
    const analysis = analyzeContentPatterns(videos, (s) => ({ videoId: s.videoId, features: { hookType: 'x' } }), undefined, { minSampleSize: 5 });
    expect(analysis.patterns).toEqual([]);
  });

  it('pearson is exact for perfect linear correlation', () => {
    expect(pearson([1, 2, 3, 4], [2, 4, 6, 8])).toBeCloseTo(1, 5);
    expect(pearson([1, 2, 3, 4], [8, 6, 4, 2])).toBeCloseTo(-1, 5);
    expect(pearson([1, 2], [1, 2])).toBeCloseTo(1, 5);
    expect(pearson([1, 2, 3], [5, 5, 5])).toBe(0);
  });

  it('groups outcomes by feature value', () => {
    const rows = [
      { features: { hookType: 'question' }, outcome: 60 },
      { features: { hookType: 'question' }, outcome: 70 },
      { features: { hookType: 'statement' }, outcome: 40 },
    ];
    const groups = outcomeByFeature(rows, 'hookType');
    expect(groups[0]?.value).toBe('question');
    expect(groups[0]?.mean).toBe(65);
    expect(groups[0]?.sampleSize).toBe(2);
  });
});
