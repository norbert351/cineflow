import { METRIC_IDS, metricsWindowSchema, type MetricId, type MetricsWindow } from '@cineflow/shared';

/**
 * Metrics foundation (Phase 14). Definitions, derived metrics, window
 * compatibility and aggregation. Derived metrics (CTR, engagement rate) are
 * computed from raw inputs and never silently defaulted to zero when inputs
 * are missing.
 */

export interface MetricDefinition {
  id: MetricId;
  kind: 'raw' | 'derived' | 'rate';
  unit: string;
  description: string;
  min: number;
  max?: number;
}

export const METRIC_DEFINITIONS: Record<MetricId, MetricDefinition> = {
  impressions: { id: 'impressions', kind: 'raw', unit: 'count', description: 'distinct impressions served', min: 0 },
  views: { id: 'views', kind: 'raw', unit: 'count', description: 'views', min: 0 },
  ctr: { id: 'ctr', kind: 'rate', unit: '0-1', description: 'views / impressions', min: 0, max: 1 },
  averageViewDurationMs: { id: 'averageViewDurationMs', kind: 'raw', unit: 'ms', description: 'mean watch time per view', min: 0 },
  averagePercentageViewed: { id: 'averagePercentageViewed', kind: 'rate', unit: '0-100', description: 'mean percentage of the video watched', min: 0, max: 100 },
  watchTimeMs: { id: 'watchTimeMs', kind: 'raw', unit: 'ms', description: 'total watch time', min: 0 },
  likes: { id: 'likes', kind: 'raw', unit: 'count', description: 'likes', min: 0 },
  comments: { id: 'comments', kind: 'raw', unit: 'count', description: 'comments', min: 0 },
  shares: { id: 'shares', kind: 'raw', unit: 'count', description: 'shares', min: 0 },
  subscribersGained: { id: 'subscribersGained', kind: 'raw', unit: 'count', description: 'subscribers gained', min: 0 },
  subscribersLost: { id: 'subscribersLost', kind: 'raw', unit: 'count', description: 'subscribers lost', min: 0 },
  returningViewers: { id: 'returningViewers', kind: 'raw', unit: 'count', description: 'returning viewers', min: 0 },
  newViewers: { id: 'newViewers', kind: 'raw', unit: 'count', description: 'new viewers', min: 0 },
  engagementRate: { id: 'engagementRate', kind: 'derived', unit: '0-1', description: '(likes + comments + shares) / views', min: 0, max: 1 },
};

export interface ValidationIssue {
  metric: string;
  message: string;
}

/** Validate a raw metrics record against definitions and ranges. */
export function validateMetrics(metrics: Record<string, number>): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  for (const [key, value] of Object.entries(metrics)) {
    if (!METRIC_IDS.includes(key as MetricId)) {
      issues.push({ metric: key, message: `unknown metric id ${key}` });
      continue;
    }
    const definition = METRIC_DEFINITIONS[key as MetricId];
    if (typeof value !== 'number' || Number.isNaN(value)) {
      issues.push({ metric: key, message: `metric ${key} is not a number` });
      continue;
    }
    if (value < definition.min) {
      issues.push({ metric: key, message: `metric ${key} below minimum ${definition.min}` });
    }
    if (definition.max !== undefined && value > definition.max) {
      issues.push({ metric: key, message: `metric ${key} above maximum ${definition.max}` });
    }
  }
  return issues;
}

/** CTR is views / impressions. Undefined when impressions are missing or zero. */
export function deriveCtr(metrics: Record<string, number>): number | undefined {
  const impressions = metrics.impressions;
  const views = metrics.views;
  if (impressions === undefined || views === undefined || impressions <= 0) {
    return undefined;
  }
  return views / impressions;
}

/** Engagement rate is (likes + comments + shares) / views. Undefined without views. */
export function deriveEngagementRate(metrics: Record<string, number>): number | undefined {
  const views = metrics.views;
  if (views === undefined || views <= 0) {
    return undefined;
  }
  const interactions = (metrics.likes ?? 0) + (metrics.comments ?? 0) + (metrics.shares ?? 0);
  return interactions / views;
}

/** Fill derived metrics into a snapshot metrics record. Never fabricates zeros. */
export function withDerivedMetrics(metrics: Record<string, number>): Record<string, number> {
  const result: Record<string, number> = { ...metrics };
  const ctr = deriveCtr(metrics);
  if (ctr !== undefined) {
    result.ctr = ctr;
  }
  const engagement = deriveEngagementRate(metrics);
  if (engagement !== undefined) {
    result.engagementRate = engagement;
  }
  return result;
}

/** Windows a snapshot may be comparable against. Same or shorter always, longer never. */
export function windowCompatible(measurement: MetricsWindow, baseline: MetricsWindow): boolean {
  if (measurement === baseline) return true;
  const order: MetricsWindow[] = ['24h', '48h', '7d', '28d', '90d', 'lifetime'];
  const measured = order.indexOf(measurement);
  const against = order.indexOf(baseline);
  return measured !== -1 && against !== -1 && measured <= against;
}

/** Explicit label for cross-window comparisons. Throws for incompatible windows. */
export function comparisonLabel(measurement: MetricsWindow, baseline: MetricsWindow): string {
  if (!windowCompatible(measurement, baseline)) {
    throw new Error(`incompatible measurement windows: ${measurement} cannot be compared against ${baseline} without labeling`);
  }
  if (measurement === baseline) {
    return `${measurement} vs ${baseline} (same window)`;
  }
  return `${measurement} vs ${baseline} (labeled: shorter window, less mature data)`;
}

/** Mean of a numeric field across snapshots, undefined when the list is empty. */
export function mean(values: number[]): number | undefined {
  if (values.length === 0) return undefined;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

/** Median, undefined when the list is empty. */
export function median(values: number[]): number | undefined {
  if (values.length === 0) return undefined;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[middle];
  return (sorted[middle - 1]! + sorted[middle]!) / 2;
}

/** Standard deviation, undefined for fewer than 2 values. */
export function standardDeviation(values: number[]): number | undefined {
  if (values.length < 2) return undefined;
  const avg = mean(values)!;
  const variance = values.reduce((sum, value) => sum + (value - avg) ** 2, 0) / (values.length - 1);
  return Math.sqrt(variance);
}

/** Robust outlier detection: outside median +/- 3 scaled MAD. */
export function outliers(values: number[]): number[] {
  if (values.length < 4) return [];
  const med = median(values)!;
  const deviations = values.map((value) => Math.abs(value - med));
  const mad = median(deviations) ?? 0;
  const scale = 1.4826 * (mad || 1);
  return values.filter((value) => Math.abs(value - med) > 3 * scale);
}

export function isValidWindow(value: string): value is MetricsWindow {
  return metricsWindowSchema.safeParse(value).success;
}

export function metricDefinition(id: MetricId): MetricDefinition {
  return METRIC_DEFINITIONS[id];
}
