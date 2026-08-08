import { describe, expect, it } from 'vitest';
import { analyzeTopics, confidenceForSampleSize, strongTopics, weakTopics } from './topic.js';
import { makeSnapshot } from '@cineflow/performance';

function snapshot(id: string, retention: number, watchTimeMs: number) {
  return makeSnapshot({
    snapshotId: id, videoId: `v-${id}`, channelId: 'chan-a', platform: 'youtube',
    publishedAt: '2026-06-01T10:00:00Z', window: '28d',
    metrics: { impressions: 1000, views: 100, ctr: 0.1, averagePercentageViewed: retention, watchTimeMs },
    retentionCurve: [{ timeMs: 0, value: 100 }],
    capturedAt: '2026-06-28T10:00:00Z', source: 'spec',
  });
}

describe('topic analysis', () => {
  it('never declares a topic successful from one video', () => {
    const analysis = analyzeTopics([snapshot('single', 90, 1_000_000)], () => ({ topic: 'bioluminescence' }));
    expect(analysis.outcomes[0]?.sampleSize).toBe(1);
    expect(analysis.outcomes[0]?.confidence).toBe('none');
    expect(strongTopics(analysis)).toEqual([]);
  });

  it('requires a configurable minimum sample size', () => {
    const videos = Array.from({ length: 4 }, (_, i) => snapshot(`t${i}`, 55 + i, 100_000));
    const strict = analyzeTopics(videos, () => ({ topic: 'bioluminescence' }), { minSampleSize: 5 });
    expect(strict.outcomes[0]?.confidence).toBe('none');
    const loose = analyzeTopics(videos, () => ({ topic: 'bioluminescence' }), { minSampleSize: 3 });
    expect(loose.outcomes[0]?.confidence).toBe('low');
  });

  it('scales confidence with sample size', () => {
    expect(confidenceForSampleSize(1, 5)).toBe('none');
    expect(confidenceForSampleSize(5, 5)).toBe('low');
    expect(confidenceForSampleSize(10, 5)).toBe('medium');
    expect(confidenceForSampleSize(30, 5)).toBe('high');
  });

  it('ranks strong topics by watch time with sample discipline', () => {
    const videos = [
      ...Array.from({ length: 6 }, (_, i) => snapshot(`a${i}`, 60, 500_000)),
      ...Array.from({ length: 6 }, (_, i) => snapshot(`b${i}`, 40, 100_000)),
    ];
    const analysis = analyzeTopics(videos, (s) => (s.videoId.includes('v-a') ? { topic: 'bioluminescence' } : { topic: 'shipwrecks' }), { minSampleSize: 5 });
    const strong = strongTopics(analysis);
    expect(strong[0]?.topic).toBe('bioluminescence');
    expect(weakTopics(analysis, 50)[0]?.topic).toBe('shipwrecks');
  });

  it('supports subtopics', () => {
    const analysis = analyzeTopics([snapshot('s1', 60, 100)], () => ({ topic: 'bioluminescence', subtopic: 'squid' }));
    expect(analysis.outcomes[0]?.subtopic).toBe('squid');
  });
});
