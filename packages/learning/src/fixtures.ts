import { makeSnapshot } from '@cineflow/performance';
import type { PerformanceSnapshot } from '@cineflow/shared';

/**
 * Phase 14 test fixtures. One canonical dataset covering: strong and weak
 * videos, all four CTR patterns, small and large samples, missing and
 * delayed metrics, duplicates, outliers, multiple channels and niches.
 * Not for production use.
 */

export const CHANNEL_A = 'chan-deep-currents';
export const CHANNEL_B = 'chan-fintech-pulse';
export const NICHE_A = 'documentary';
export const NICHE_B = 'finance';

export const PUBLISHED_AT = '2026-06-01T10:00:00Z';
export const CAPTURED_AT = '2026-06-28T10:00:00Z';

export function snapshot(
  id: string,
  overrides: Partial<PerformanceSnapshot> = {},
): PerformanceSnapshot {
  return makeSnapshot({
    snapshotId: id,
    videoId: overrides.videoId ?? `vid-${id}`,
    channelId: overrides.channelId ?? CHANNEL_A,
    platform: 'youtube',
    publishedAt: overrides.publishedAt ?? PUBLISHED_AT,
    window: overrides.window ?? '28d',
    metrics: overrides.metrics ?? { impressions: 10_000, views: 800 },
    retentionCurve: overrides.retentionCurve ?? [
      { timeMs: 0, value: 100 },
      { timeMs: 5000, value: 90 },
      { timeMs: 30_000, value: 70 },
      { timeMs: 60_000, value: 55 },
      { timeMs: 90_000, value: 45 },
      { timeMs: 120_000, value: 40 },
    ],
    capturedAt: overrides.capturedAt ?? CAPTURED_AT,
    source: 'fixtures',
  });
}

export function retentionCurveWith(drops: Array<{ atMs: number; value: number }>): PerformanceSnapshot['retentionCurve'] {
  return [{ timeMs: 0, value: 100 }, ...drops.map((drop) => ({ timeMs: drop.atMs, value: drop.value }))];
}

/** 8 comparable videos, question hooks, strong retention: the canonical set. */
export function strongVideos(): PerformanceSnapshot[] {
  const videos: PerformanceSnapshot[] = [];
  for (let i = 1; i <= 8; i += 1) {
    videos.push(
      snapshot(`strong-${i}`, {
        videoId: `vid-strong-${i}`,
        metrics: { impressions: 20_000 + i * 1000, views: 1600 + i * 100, ctr: 0.08, averagePercentageViewed: 58 + i, averageViewDurationMs: 180_000, watchTimeMs: 300_000_000, likes: 120, comments: 18, shares: 9, engagementRate: 0.09, subscribersGained: 40 },
        retentionCurve: retentionCurveWith([
          { atMs: 5000, value: 95 },
          { atMs: 30_000, value: 80 },
          { atMs: 60_000, value: 70 },
          { atMs: 90_000, value: 62 },
          { atMs: 120_000, value: 58 },
        ]),
      }),
    );
  }
  return videos;
}

/** 8 videos, statement hooks, weak retention: the weak set. */
export function weakVideos(): PerformanceSnapshot[] {
  const videos: PerformanceSnapshot[] = [];
  for (let i = 1; i <= 8; i += 1) {
    videos.push(
      snapshot(`weak-${i}`, {
        videoId: `vid-weak-${i}`,
        metrics: { impressions: 15_000, views: 700, ctr: 0.047, averagePercentageViewed: 24, averageViewDurationMs: 55_000, watchTimeMs: 40_000_000, likes: 30, comments: 4, shares: 2, engagementRate: 0.05, subscribersGained: 5 },
        retentionCurve: retentionCurveWith([
          { atMs: 5000, value: 70 },
          { atMs: 30_000, value: 42 },
          { atMs: 60_000, value: 30 },
          { atMs: 90_000, value: 24 },
          { atMs: 120_000, value: 20 },
        ]),
      }),
    );
  }
  return videos;
}

/** One video per CTR quadrant. */
export function ctrQuadrants(): PerformanceSnapshot[] {
  return [
    snapshot('q-hclr', { videoId: 'vid-high-ctr-low-ret', metrics: { impressions: 50_000, views: 4500, ctr: 0.09, averagePercentageViewed: 20 } }),
    snapshot('q-lchr', { videoId: 'vid-low-ctr-high-ret', metrics: { impressions: 50_000, views: 1500, ctr: 0.03, averagePercentageViewed: 62 } }),
    snapshot('q-hchr', { videoId: 'vid-high-ctr-high-ret', metrics: { impressions: 50_000, views: 4500, ctr: 0.09, averagePercentageViewed: 62 } }),
    snapshot('q-lclr', { videoId: 'vid-low-ctr-low-ret', metrics: { impressions: 50_000, views: 1500, ctr: 0.03, averagePercentageViewed: 20 } }),
  ];
}

/** A single video: must NEVER produce strong conclusions. */
export function singleVideo(): PerformanceSnapshot[] {
  return [snapshot('single-1', { videoId: 'vid-single', metrics: { impressions: 100_000, views: 8000, ctr: 0.08, averagePercentageViewed: 60 } })];
}

/** Missing metrics: no views, no CTR. */
export function missingMetrics(): PerformanceSnapshot[] {
  return [snapshot('missing-1', { videoId: 'vid-missing', metrics: { impressions: 5000, averagePercentageViewed: 40 } })];
}

/** Delayed metrics: 24h window captured 10 days after publication. */
export function delayedMetrics(): PerformanceSnapshot[] {
  return [snapshot('delayed-1', { videoId: 'vid-delayed', window: '24h', capturedAt: '2026-06-11T10:00:00Z', metrics: { impressions: 1000, views: 100 } })];
}

/** Exact duplicate snapshots (same video, window, capturedAt). */
export function duplicateSnapshots(): PerformanceSnapshot[] {
  const original = snapshot('dup-1', { videoId: 'vid-dup' });
  return [original, { ...original, snapshotId: 'dup-1-copy' }];
}

/** Outliers: one video 10x the channel's typical views. */
export function outliers(): PerformanceSnapshot[] {
  const base = strongVideos();
  base.push(snapshot('outlier-1', { videoId: 'vid-outlier', metrics: { impressions: 2_000_000, views: 150_000, ctr: 0.075, averagePercentageViewed: 55 } }));
  return base;
}

/** Second channel, different niche: must stay isolated. */
export function otherChannel(): PerformanceSnapshot[] {
  return [snapshot('b-1', { channelId: CHANNEL_B, videoId: 'vid-b-1', metrics: { impressions: 30_000, views: 900, ctr: 0.03, averagePercentageViewed: 30 } })];
}

/** Topic tagging helper mirroring channel config topics. */
export function topicOf(snapshot: PerformanceSnapshot): { topic: string; subtopic?: string } | undefined {
  if (snapshot.videoId.includes('strong')) return { topic: 'bioluminescence', subtopic: 'deep sea creatures' };
  if (snapshot.videoId.includes('weak')) return { topic: 'shipwrecks' };
  if (snapshot.videoId.includes('b-1')) return { topic: 'index funds' };
  return undefined;
}

/** Content features mirroring production plan features. */
export function featuresOf(snapshot: PerformanceSnapshot): { videoId: string; features: Record<string, number | string> } | undefined {
  if (!snapshot.videoId.includes('strong') && !snapshot.videoId.includes('weak')) return undefined;
  const question = snapshot.videoId.includes('strong');
  return {
    videoId: snapshot.videoId,
    features: {
      hookType: question ? 'question' : 'statement',
      videoLengthMs: 120_000,
      chapterCount: question ? 5 : 3,
      narrativeStructure: question ? 'question-led' : 'linear',
      emotionalArc: question ? 'curiosity' : 'neutral',
      visualDensity: question ? 0.8 : 0.5,
      editingRhythm: question ? 9 : 5,
      sceneDurationMs: question ? 8000 : 15_000,
      assetDiversity: question ? 12 : 6,
      transitionDensity: question ? 0.7 : 0.4,
      audioDensity: question ? 0.9 : 0.6,
      titleStructure: question ? 'question' : 'statement',
      thumbnailText: question ? 'question-mark' : 'plain',
    },
  };
}
