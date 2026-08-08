import { describe, expect, it } from 'vitest';
import { ChannelBaselineCalculator, compareToBaseline, ExperimentTracker, InMemorySnapshotStore, makeSnapshot, outlierMetrics } from './performance.js';

function snapshot(id: string, channel: string, window: '28d' | '7d' = '28d', views = 100) {
  return makeSnapshot({
    snapshotId: id, videoId: `v-${id}`, channelId: channel, platform: 'youtube',
    publishedAt: '2026-06-01T10:00:00Z', window, metrics: { impressions: 1000, views, ctr: views / 1000, averagePercentageViewed: 50, watchTimeMs: 60_000 },
    retentionCurve: [{ timeMs: 0, value: 100 }, { timeMs: 30_000, value: 50 }],
    capturedAt: '2026-06-28T10:00:00Z', source: 'spec',
  });
}

describe('performance snapshots', () => {
  it('stores snapshots immutably and rejects overwrites', async () => {
    const store = new InMemorySnapshotStore();
    await store.store(snapshot('s1', 'chan-a'));
    await expect(store.store(snapshot('s1', 'chan-a'))).rejects.toThrow(/immutable/);
    const fetched = await store.get('s1');
    expect(fetched?.videoId).toBe('v-s1');
    fetched!.metrics.views = 999;
    const again = await store.get('s1');
    expect(again?.metrics.views).toBe(100);
  });

  it('derives CTR into snapshots', () => {
    const snap = snapshot('s2', 'chan-a');
    expect(snap.metrics.ctr).toBe(0.1);
  });

  it('lists snapshots per video and channel', async () => {
    const store = new InMemorySnapshotStore();
    await store.store(snapshot('a1', 'chan-a'));
    await store.store(snapshot('a2', 'chan-a'));
    await store.store(snapshot('b1', 'chan-b'));
    expect((await store.listForChannel('chan-a')).length).toBe(2);
    expect((await store.listForVideo('v-a1')).length).toBe(1);
  });
});

describe('channel baseline', () => {
  it('computes a rolling baseline from the channel own snapshots only', async () => {
    const store = new InMemorySnapshotStore();
    for (let i = 0; i < 8; i += 1) await store.store(snapshot(`b-${i}`, 'chan-a', '28d', 100 + i * 10));
    await store.store(snapshot('leak', 'chan-b', '28d', 999_999));
    const calculator = new ChannelBaselineCalculator({ window: '28d', minSampleSize: 5 });
    const baseline = await calculator.calculate('chan-a', store);
    expect(baseline.sampleSize).toBe(8);
    expect(baseline.metrics.views).toBeCloseTo(135, 0);
    expect(calculator.hasEnoughSamples(baseline)).toBe(true);
  });

  it('returns an empty baseline without enough data', async () => {
    const store = new InMemorySnapshotStore();
    await store.store(snapshot('only', 'chan-a'));
    const calculator = new ChannelBaselineCalculator({ window: '28d', minSampleSize: 5 });
    const baseline = await calculator.calculate('chan-a', store);
    expect(baseline.sampleSize).toBe(1);
    expect(calculator.hasEnoughSamples(baseline)).toBe(false);
  });

  it('compares a snapshot to its baseline with window labeling', async () => {
    const store = new InMemorySnapshotStore();
    for (let i = 0; i < 8; i += 1) await store.store(snapshot(`c-${i}`, 'chan-a', '28d', 100));
    const baseline = await new ChannelBaselineCalculator({ window: '28d' }).calculate('chan-a', store);
    const comparison = compareToBaseline(snapshot('new', 'chan-a', '28d', 150), baseline);
    expect(comparison.deltas.views).toBeCloseTo(0.5, 1);
    expect(comparison.label).toContain('28d');
  });
});

describe('outliers and experiments', () => {
  it('flags outlier snapshots vs the channel history', async () => {
    const store = new InMemorySnapshotStore();
    for (let i = 0; i < 8; i += 1) await store.store(snapshot(`o-${i}`, 'chan-a', '28d', 100));
    await store.store(snapshot('spike', 'chan-a', '28d', 10_000));
    const all = await store.listForChannel('chan-a');
    const flagged = outlierMetrics(all);
    expect(flagged.some((f) => f.snapshotId === 'spike')).toBe(true);
  });

  it('tracks experiments with sample-size discipline', () => {
    const tracker = new ExperimentTracker();
    tracker.register({ schemaVersion: '1.0.0', experimentId: 'exp-1', channelId: 'chan-a', hypothesis: 'question hooks hold retention', variable: 'hook type', control: 'statement', variant: 'question', startedAt: '2026-06-01T00:00:00Z', sampleSize: 0, confidence: 'none' });
    const tiny = tracker.conclude('exp-1', 'no measurable difference', 2);
    expect(tiny.confidence).toBe('none');
    const solid = tracker.conclude('exp-1', 'variant held retention', 30);
    expect(solid.confidence).toBe('high');
  });
});
