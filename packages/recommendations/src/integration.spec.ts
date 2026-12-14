import { describe, expect, it } from 'vitest';
import { RecommendationEngine } from './recommendations.js';
import { MockAnalyticsProvider } from '@cineflow/analytics-providers';
import { analyzeRetention } from '@cineflow/retention-analysis';
import { analyzeCtr } from '@cineflow/ctr-analysis';
import { analyzeTopics } from '@cineflow/topic-analysis';
import { analyzeContentPatterns } from '@cineflow/content-analysis';
import { buildChannelLearningProfile, generateLearningSignals } from '@cineflow/learning';
import { ChannelBaselineCalculator, InMemorySnapshotStore, makeSnapshot } from '@cineflow/performance';
import { assessSnapshot } from '@cineflow/analytics';
import { CHANNEL_A, NICHE_A, featuresOf, snapshot, strongVideos, topicOf, weakVideos } from '@cineflow/learning';
import type { AnalyticsIdentity, PlatformId } from '@cineflow/shared';

type ManualPublishedVideoArtifact = {
  schemaVersion: string;
  artifactId: string;
  videoId: string;
  channelId: string;
  platform: PlatformId;
  publishedAt: string;
  url: string;
  title: string;
  description: string;
  tags: string[];
  analytics: AnalyticsIdentity;
};

/**
 * Phase 14 integration test. Complete mocked flow:
 * Manually published video -> Analytics Provider -> PerformanceSnapshot ->
 * Retention Analysis -> CTR Analysis -> Topic Analysis -> Learning Signals ->
 * Channel Learning Profile -> Recommendations.
 * Final recommendations must carry evidence and confidence.
 */

const artifact: ManualPublishedVideoArtifact = {
  schemaVersion: '1.0.0',
  artifactId: 'art-1',
  videoId: 'vid-strong-1',
  channelId: CHANNEL_A,
  platform: 'youtube',
  publishedAt: '2026-06-01T10:00:00Z',
  url: 'https://youtube.com/watch?v=vid-strong-1',
  title: 'Bioluminescence in the deep sea',
  description: 'A deep dive into deep sea bioluminescence.',
  tags: [],
  analytics: {
    schemaVersion: '1.0.0',
    platform: 'youtube',
    videoId: 'vid-strong-1',
    url: 'https://youtube.com/watch?v=vid-strong-1',
    publishedAt: '2026-06-01T10:00:00Z',
    channel: CHANNEL_A,
    title: 'Bioluminescence in the deep sea',
    durationMs: 120_000,
    state: 'PUBLISHED',
  },
};

describe('phase 14 integration: analytics and continuous learning', () => {
  it('runs the full mocked flow and produces evidence-backed recommendations', async () => {
    const store = new InMemorySnapshotStore();
    const videos = [...strongVideos(), ...weakVideos()];

    // 1. PublishedArtifact -> Analytics Provider (mocked) -> PerformanceSnapshot
    const provider = new MockAnalyticsProvider(() => snapshot('integ-1', {
      videoId: artifact.videoId,
      metrics: { impressions: 24_000, views: 1900, ctr: 0.08, averagePercentageViewed: 60, averageViewDurationMs: 180_000, watchTimeMs: 342_000_000, likes: 140, comments: 20, shares: 10, engagementRate: 0.09, subscribersGained: 45 },
    }));
    const fetched = await provider.fetch({
      credential: { envVar: 'NONE', label: 'mock' },
      videoId: artifact.videoId,
      channelId: artifact.channelId,
      window: '28d',
    });
    expect(fetched.snapshot.videoId).toBe(artifact.videoId);

    // 2. Data quality gate before storing
    const quality = assessSnapshot(fetched.snapshot);
    expect(quality.clean).toBe(true);
    await store.store(fetched.snapshot);
    for (const video of videos) await store.store(video);

    // 3. Performance snapshots + channel baseline
    const baseline = await new ChannelBaselineCalculator({ window: '28d', minSampleSize: 5 }).calculate(CHANNEL_A, store);
    expect(baseline.sampleSize).toBeGreaterThan(5);

    // 4. Retention Analysis
    const retentions = [...videos, fetched.snapshot].map((video) => analyzeRetention(video, {
      chapters: [{ id: 'c1', title: 'Intro', startMs: 0, endMs: 15_000 }],
      scenes: [{ id: 'sc1', label: 'open ocean', startMs: 15_000, endMs: 60_000 }],
    }));
    expect(retentions[0]?.events.length).toBeGreaterThan(0);

    // 5. CTR Analysis (always with impressions)
    const ctrs = [...videos, fetched.snapshot].map((video) => analyzeCtr(video)).filter((c): c is NonNullable<typeof c> => c !== undefined);
    expect(ctrs.some((c) => c.pattern === 'high-ctr-high-retention')).toBe(true);

    // 6. Topic Analysis with sample discipline
    const topics = analyzeTopics([...videos, fetched.snapshot], topicOf);
    expect(topics.outcomes.every((outcome) => outcome.confidence !== 'high' || outcome.sampleSize >= 30)).toBe(true);

    // 7. Content Pattern Analysis: correlation only, never causation
    const content = analyzeContentPatterns([...videos, fetched.snapshot], featuresOf);
    expect(content.patterns.every((pattern) => pattern.causalClaim === false)).toBe(true);

    // 8. Learning Signals
    const signals = generateLearningSignals({
      channelId: CHANNEL_A,
      snapshots: [...videos, fetched.snapshot],
      retention: retentions,
      ctr: ctrs,
      topics,
      content,
      baseline,
      window: '28d',
    });
    expect(signals.length).toBeGreaterThan(0);
    expect(signals.every((signal) => signal.sampleSize >= 5 && signal.confidence !== 'none')).toBe(true);

    // 9. Channel Learning Profile (the ONLY interface downstream may consume)
    const profile = buildChannelLearningProfile(CHANNEL_A, signals);
    expect(profile.channelId).toBe(CHANNEL_A);
    expect(profile.lastUpdated).toBeDefined();

    // 10. Recommendations with evidence and confidence
    const engine = new RecommendationEngine({ minConfidence: 'low', minSampleSize: 5 });
    const recommendations = engine.recommend({ channelId: CHANNEL_A, channelName: 'Deep Currents', niche: NICHE_A, signals, profile, baseline });
    expect(recommendations.length).toBeGreaterThan(0);
    for (const recommendation of recommendations) {
      expect(recommendation.evidence.length).toBeGreaterThan(10);
      expect(['low', 'medium', 'high']).toContain(recommendation.confidence);
      expect(recommendation.expiry).toBeDefined();
      expect(recommendation.applicableChannel).toBe('Deep Currents');
      expect(recommendation.applicableNiche).toBe(NICHE_A);
    }
  });

  it('never lets raw analytics mutate production plans directly', async () => {
    // The profile is the boundary: no code path exposes raw snapshots to plan mutation.
    const rawSnapshot = makeSnapshot({
      snapshotId: 'raw-1', videoId: 'v', channelId: CHANNEL_A, platform: 'youtube',
      publishedAt: '2026-06-01T10:00:00Z', window: '28d', metrics: { views: 1 },
      retentionCurve: [{ timeMs: 0, value: 100 }], capturedAt: '2026-06-28T10:00:00Z', source: 'spec',
    });
    const signals = generateLearningSignals({ channelId: CHANNEL_A, snapshots: [rawSnapshot], window: '28d' });
    expect(signals).toEqual([]);
    const profile = buildChannelLearningProfile(CHANNEL_A, signals);
    expect(profile.confidence).toBe('none');
  });
});
