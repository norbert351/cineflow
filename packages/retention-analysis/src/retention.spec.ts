import { describe, expect, it } from 'vitest';
import { analyzeRetention } from './retention.js';
import { makeSnapshot } from '@cineflow/performance';

function snapshotWithCurve(curve: Array<{ timeMs: number; value: number }>) {
  return makeSnapshot({
    snapshotId: 'ret-1', videoId: 'v1', channelId: 'chan-a', platform: 'youtube',
    publishedAt: '2026-06-01T10:00:00Z', window: '28d',
    metrics: { impressions: 1000, views: 100 },
    retentionCurve: curve,
    capturedAt: '2026-06-28T10:00:00Z', source: 'spec',
  });
}

const smoothCurve = [
  { timeMs: 0, value: 100 },
  { timeMs: 5000, value: 95 },
  { timeMs: 30_000, value: 80 },
  { timeMs: 60_000, value: 70 },
  { timeMs: 90_000, value: 62 },
  { timeMs: 120_000, value: 58 },
];

describe('retention analysis', () => {
  it('reports an observed opening drop with severity', () => {
    const curve = [{ timeMs: 0, value: 100 }, { timeMs: 5000, value: 60 }, ...smoothCurve.slice(2)];
    const analysis = analyzeRetention(snapshotWithCurve(curve));
    const opening = analysis.events.find((event) => event.type === 'opening-drop');
    expect(opening).toBeDefined();
    expect(opening?.evidence).toBe('observed');
    expect(opening?.delta).toBeLessThan(-20);
  });

  it('never claims why viewers left', () => {
    const curve = [{ timeMs: 0, value: 100 }, { timeMs: 5000, value: 40 }, ...smoothCurve.slice(2)];
    const analysis = analyzeRetention(snapshotWithCurve(curve));
    const opening = analysis.events.find((event) => event.type === 'opening-drop');
    expect(opening?.mappedTo).toEqual([]);
    expect(analysis.events.every((event) => event.evidence !== 'speculative' || event.type === 'strong-section')).toBe(true);
  });

  it('detects abrupt exits and rewatches', () => {
    const curve = [
      { timeMs: 0, value: 100 },
      { timeMs: 10_000, value: 90 },
      { timeMs: 11_000, value: 50 },
      { timeMs: 12_000, value: 70 },
      { timeMs: 120_000, value: 55 },
    ];
    const analysis = analyzeRetention(snapshotWithCurve(curve));
    expect(analysis.events.some((event) => event.type === 'abrupt-exit')).toBe(true);
    expect(analysis.events.some((event) => event.type === 'rewatch')).toBe(true);
  });

  it('maps events onto chapters when plans are provided', () => {
    const curve = [{ timeMs: 0, value: 100 }, { timeMs: 5000, value: 60 }, ...smoothCurve.slice(2)];
    const analysis = analyzeRetention(snapshotWithCurve(curve), {
      chapters: [{ id: 'c1', title: 'Intro', startMs: 0, endMs: 20_000 }],
      scenes: [{ id: 'sc1', label: 'deep sea', startMs: 20_000, endMs: 60_000 }],
    });
    const opening = analysis.events.find((event) => event.type === 'opening-drop');
    expect(opening?.mappedTo.some((m) => m.kind === 'chapter' && m.ref === 'c1')).toBe(true);
  });

  it('flags ending behavior', () => {
    const curve = [...smoothCurve.slice(0, -1), { timeMs: 110_000, value: 58 }, { timeMs: 120_000, value: 10 }];
    const analysis = analyzeRetention(snapshotWithCurve(curve));
    const ending = analysis.events.find((event) => event.type === 'ending-behavior');
    expect(ending).toBeDefined();
    expect(ending?.severity).toBe('high');
  });

  it('detects stable sections', () => {
    const curve = [...smoothCurve, { timeMs: 150_000, value: 58 }, { timeMs: 180_000, value: 58 }];
    const analysis = analyzeRetention(snapshotWithCurve(curve));
    expect(analysis.events.some((event) => event.type === 'stable-section')).toBe(true);
  });
});
