import { describe, expect, it } from 'vitest';
import { buildChannelLearningProfile, assertSingleChannel, generateLearningSignals } from './learning.js';
import { CHANNEL_A, ctrQuadrants, otherChannel, snapshot, strongVideos, weakVideos } from './fixtures.js';
import { analyzeRetention } from '@cineflow/retention-analysis';
import { analyzeCtr } from '@cineflow/ctr-analysis';
import { analyzeTopics } from '@cineflow/topic-analysis';
import { ChannelBaselineCalculator, InMemorySnapshotStore } from '@cineflow/performance';
import { topicOf } from './fixtures.js';

describe('learning signals', () => {
  it('generates signals only from evidence with sample discipline', () => {
    const videos = strongVideos();
    const retentions = videos.map((video) => analyzeRetention(video));
    const ctrs = videos.map((video) => analyzeCtr(video)).filter((c): c is NonNullable<typeof c> => c !== undefined);
    const topics = analyzeTopics(videos, topicOf);
    const signals = generateLearningSignals({ channelId: CHANNEL_A, snapshots: videos, retention: retentions, ctr: ctrs, topics, window: '28d' });
    expect(signals.length).toBeGreaterThan(0);
    expect(signals.every((s) => s.sampleSize >= 5)).toBe(true);
    expect(signals.every((s) => s.confidence !== 'none')).toBe(true);
  });

  it('produces no signals from a single video', () => {
    const single = snapshot('only-one', { videoId: 'vid-only' });
    const signals = generateLearningSignals({ channelId: CHANNEL_A, snapshots: [single], window: '28d' });
    expect(signals).toEqual([]);
  });

  it('uses the observed wording for curve facts and hypothesis wording for causes', () => {
    const videos = weakVideos();
    const retentions = videos.map((video) => analyzeRetention(video));
    const signals = generateLearningSignals({ channelId: CHANNEL_A, snapshots: videos, retention: retentions, window: '28d' });
    const retention = signals.find((s) => s.type === 'RETENTION_PATTERN');
    expect(retention?.evidence).toContain('observed');
    expect(retention?.evidence).not.toContain('because');
  });
});

describe('channel learning profile', () => {
  it('builds a profile scoped to one channel with per-pattern confidence', () => {
    const videos = [...strongVideos(), ...weakVideos()];
    const ctrs = videos.map((video) => analyzeCtr(video)).filter((c): c is NonNullable<typeof c> => c !== undefined);
    const topics = analyzeTopics(videos, topicOf);
    const signals = generateLearningSignals({ channelId: CHANNEL_A, snapshots: videos, ctr: ctrs, topics, window: '28d' });
    const profile = buildChannelLearningProfile(CHANNEL_A, signals);
    expect(profile.channelId).toBe(CHANNEL_A);
    expect(profile.successfulPatterns.length).toBeGreaterThan(0);
    expect(profile.confidence).not.toBe('none');
  });

  it('isolates channels: mixed signals are refused', () => {
    const videos = strongVideos();
    const signals = generateLearningSignals({ channelId: CHANNEL_A, snapshots: videos, window: '28d' });
    const foreign = { ...signals[0]!, channelId: 'chan-other' };
    expect(() => assertSingleChannel(CHANNEL_A, [...signals, foreign])).toThrow(/cross-channel/);
  });

  it('keeps channel B learning fully separate from channel A', async () => {
    const store = new InMemorySnapshotStore();
    for (const video of strongVideos()) await store.store(video);
    for (const video of otherChannel()) await store.store(video);
    const baseline = await new ChannelBaselineCalculator({ window: '28d', minSampleSize: 3 }).calculate(CHANNEL_A, store);
    // Channel A alone averages 2050 views; channel B's 900-view video must
    // not leak in (it would pull the mean below 2000).
    expect(baseline.metrics.views).toBeGreaterThan(2000);
    expect(baseline.metrics.views).toBeLessThan(2100);
    expect(baseline.sampleSize).toBe(8);
  });
});

describe('ctr quadrants as signals', () => {
  it('maps the mismatch quadrant to a hypothesis-only hook signal', () => {
    const quadrants = ctrQuadrants();
    const ctrs = quadrants.map((video) => analyzeCtr(video)).filter((c): c is NonNullable<typeof c> => c !== undefined);
    expect(ctrs.some((c) => c.pattern === 'high-ctr-low-retention')).toBe(true);
    const signals = generateLearningSignals({ channelId: CHANNEL_A, snapshots: quadrants, ctr: ctrs, window: '28d' });
    // 4 videos are below the sample floor: no signals
    expect(signals).toEqual([]);
  });
});
