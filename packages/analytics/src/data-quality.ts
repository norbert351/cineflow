import { validateMetrics } from '@cineflow/metrics';
import type { PerformanceSnapshot } from '@cineflow/shared';

/**
 * Data quality (Phase 14). Detects missing, delayed, duplicated, inconsistent
 * and outlier data BEFORE it poisons learning. Missing metrics are never
 * silently treated as zero.
 */

export type QualityIssue = { code: string; severity: 'warning' | 'error'; message: string };

export interface QualityReport {
  snapshotId: string;
  clean: boolean;
  issues: QualityIssue[];
}

const REQUIRED_CORE_METRICS = ['impressions', 'views', 'averageViewDurationMs', 'averagePercentageViewed', 'watchTimeMs'] as const;

/** Per-video core metrics every snapshot should carry when the API reports them. */
export function assessSnapshot(snapshot: PerformanceSnapshot): QualityReport {
  const issues: QualityIssue[] = [];

  for (const metric of REQUIRED_CORE_METRICS) {
    if (snapshot.metrics[metric] === undefined) {
      issues.push({ code: 'MISSING_METRIC', severity: 'warning', message: `metric ${metric} is missing from snapshot ${snapshot.snapshotId}; not treating it as zero` });
    }
  }

  const rangeIssues = validateMetrics(snapshot.metrics);
  for (const issue of rangeIssues) {
    issues.push({ code: 'INVALID_METRIC', severity: 'error', message: issue.message });
  }

  const captured = new Date(snapshot.capturedAt);
  const published = new Date(snapshot.publishedAt);
  if (Number.isNaN(captured.getTime()) || Number.isNaN(published.getTime())) {
    issues.push({ code: 'INCONSISTENT_TIMESTAMP', severity: 'error', message: 'capturedAt or publishedAt is not a valid timestamp' });
  } else if (captured.getTime() < published.getTime()) {
    issues.push({ code: 'INCONSISTENT_TIMESTAMP', severity: 'error', message: 'capturedAt predates publishedAt' });
  } else if (captured.getTime() - published.getTime() > 90 * 86_400_000) {
    issues.push({ code: 'DELAYED_METRICS', severity: 'warning', message: 'snapshot captured more than 90 days after publication' });
  }

  if (snapshot.window === '24h' && captured.getTime() - published.getTime() > 7 * 86_400_000) {
    issues.push({ code: 'DELAYED_METRICS', severity: 'warning', message: '24h window measured on a video older than 7 days' });
  }

  if (snapshot.trafficSources.length > 0) {
    const total = snapshot.trafficSources.reduce((sum, source) => sum + source.share, 0);
    if (Math.abs(total - 1) > 0.05) {
      issues.push({ code: 'PARTIAL_DATASET', severity: 'warning', message: `traffic source shares sum to ${total.toFixed(2)}, not 1.0` });
    }
  }

  if (snapshot.retentionCurve.some((point) => point.value > 100 || point.value < 0)) {
    issues.push({ code: 'INVALID_RETENTION', severity: 'error', message: 'retention curve contains values outside 0-100' });
  }

  return { snapshotId: snapshot.snapshotId, clean: issues.every((issue) => issue.severity !== 'error'), issues };
}

/** Duplicate detection across a list: same video + window + capturedAt bucket. */
export function findDuplicates(snapshots: PerformanceSnapshot[]): PerformanceSnapshot[] {
  const seen = new Map<string, PerformanceSnapshot>();
  const duplicates: PerformanceSnapshot[] = [];
  for (const snapshot of snapshots) {
    const key = `${snapshot.videoId}|${snapshot.window}|${snapshot.capturedAt}`;
    if (seen.has(key)) {
      duplicates.push(snapshot);
    } else {
      seen.set(key, snapshot);
    }
  }
  return duplicates;
}

/** API gaps: snapshots that exist for one window but are missing the others. */
export function findApiGaps(snapshots: PerformanceSnapshot[]): Array<{ videoId: string; missingWindows: string[] }> {
  const byVideo = new Map<string, Set<string>>();
  for (const snapshot of snapshots) {
    const set = byVideo.get(snapshot.videoId) ?? new Set<string>();
    set.add(snapshot.window);
    byVideo.set(snapshot.videoId, set);
  }
  const allWindows = ['24h', '48h', '7d', '28d', '90d', 'lifetime'];
  const gaps: Array<{ videoId: string; missingWindows: string[] }> = [];
  for (const [videoId, windows] of byVideo) {
    const missing = allWindows.filter((window) => !windows.has(window));
    if (missing.length > 0) {
      gaps.push({ videoId, missingWindows: missing });
    }
  }
  return gaps;
}

/** Timezone sanity: capture and publication must carry explicit offsets. */
export function hasExplicitTimezone(snapshot: PerformanceSnapshot): boolean {
  return /Z$|[+-]\d{2}:\d{2}$/i.test(snapshot.capturedAt) && /Z$|[+-]\d{2}:\d{2}$/i.test(snapshot.publishedAt);
}

/** Aggregate quality assessment across a channel's snapshots. */
export function assessChannel(snapshots: PerformanceSnapshot[]): QualityReport[] {
  return snapshots.map((snapshot) => assessSnapshot(snapshot));
}
