import { mean } from '@cineflow/metrics';
import type { PerformanceSnapshot, TopicAnalysis, TopicOutcome } from '@cineflow/shared';
import { topicAnalysisSchema } from '@cineflow/shared';

/**
 * Topic performance (Phase 14). Groups snapshots by topic/subtopic and
 * summarizes outcomes with sample-size discipline: one video is never
 * declared a successful topic. Confidence is derived from the sample size,
 * not from how good the numbers look.
 */

export interface TopicAnalysisOptions {
  /** Minimum videos before a topic outcome carries any confidence. */
  minSampleSize?: number;
}

const DEFAULT_OPTIONS: Required<TopicAnalysisOptions> = { minSampleSize: 5 };

export function confidenceForSampleSize(sampleSize: number, minSampleSize: number): TopicOutcome['confidence'] {
  if (sampleSize >= Math.max(30, minSampleSize)) return 'high';
  if (sampleSize >= Math.max(10, minSampleSize)) return 'medium';
  if (sampleSize >= minSampleSize) return 'low';
  return 'none';
}

export function analyzeTopics(
  snapshots: PerformanceSnapshot[],
  topicOf: (snapshot: PerformanceSnapshot) => { topic: string; subtopic?: string } | undefined,
  options: TopicAnalysisOptions = {},
): TopicAnalysis {
  const opts = { ...DEFAULT_OPTIONS, ...options };
  const groups = new Map<string, { topic: string; subtopic: string | undefined; snapshots: PerformanceSnapshot[] }>();

  for (const snapshot of snapshots) {
    const topic = topicOf(snapshot);
    if (!topic) continue;
    const key = topic.subtopic ? `${topic.topic}::${topic.subtopic}` : topic.topic;
    const group = groups.get(key) ?? { topic: topic.topic, subtopic: topic.subtopic, snapshots: [] };
    group.snapshots.push(snapshot);
    groups.set(key, group);
  }

  const outcomes: TopicOutcome[] = [];
  for (const group of groups.values()) {
    const sampleSize = group.snapshots.length;
    const retentionValues = group.snapshots.map((snapshot) => snapshot.metrics.averagePercentageViewed).filter((v): v is number => v !== undefined);
    const ctrValues = group.snapshots.map((snapshot) => snapshot.metrics.ctr).filter((v): v is number => v !== undefined);
    const watchTimeValues = group.snapshots.map((snapshot) => snapshot.metrics.watchTimeMs).filter((v): v is number => v !== undefined);
    const subsValues = group.snapshots.map((snapshot) => snapshot.metrics.subscribersGained).filter((v): v is number => v !== undefined);

    outcomes.push({
      topic: group.topic,
      ...(group.subtopic ? { subtopic: group.subtopic } : {}),
      videoIds: group.snapshots.map((snapshot) => snapshot.videoId),
      sampleSize,
      ...(retentionValues.length > 0 ? { averagePercentageViewed: mean(retentionValues)! } : {}),
      ...(ctrValues.length > 0 ? { averageCtr: mean(ctrValues)! } : {}),
      ...(watchTimeValues.length > 0 ? { averageWatchTimeMs: mean(watchTimeValues)! } : {}),
      ...(subsValues.length > 0 ? { subscribersGained: Math.round(mean(subsValues)!) } : {}),
      confidence: confidenceForSampleSize(sampleSize, opts.minSampleSize),
    });
  }

  return topicAnalysisSchema.parse({
    schemaVersion: '1.0.0',
    channelId: snapshots[0]?.channelId ?? 'unknown',
    outcomes,
    analyzedAt: new Date().toISOString(),
  });
}

/** Rank topics by watch time but NEVER below the minimum sample. */
export function strongTopics(analysis: TopicAnalysis, options: TopicAnalysisOptions = {}): TopicOutcome[] {
  const opts = { ...DEFAULT_OPTIONS, ...options };
  return analysis.outcomes
    .filter((outcome) => outcome.sampleSize >= opts.minSampleSize)
    .sort((a, b) => (b.averageWatchTimeMs ?? 0) - (a.averageWatchTimeMs ?? 0));
}

/** Weak topics: below baseline on retention with enough samples. */
export function weakTopics(analysis: TopicAnalysis, baselineRetention: number, options: TopicAnalysisOptions = {}): TopicOutcome[] {
  const opts = { ...DEFAULT_OPTIONS, ...options };
  return analysis.outcomes.filter((outcome) => outcome.sampleSize >= opts.minSampleSize && (outcome.averagePercentageViewed ?? 0) < baselineRetention);
}
