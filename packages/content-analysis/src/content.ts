import { mean, standardDeviation } from '@cineflow/metrics';
import type { ContentAnalysis, ContentPattern, PerformanceSnapshot } from '@cineflow/shared';
import { contentAnalysisSchema } from '@cineflow/shared';

/**
 * Content pattern analysis (Phase 14). Relates content features (hook type,
 * length, chapter count, narrative structure, emotional arc, visual density,
 * editing rhythm, scene duration, asset diversity, transition density, audio
 * density, title structure, thumbnail metadata) to observed performance.
 * Correlations are reported as correlations only: causation is never
 * inferred from them.
 */

export type FeatureValue = number | string;

export interface ContentFeatures {
  videoId: string;
  features: Record<string, FeatureValue>;
}

export interface ContentAnalysisOptions {
  /** Minimum videos before a feature correlation is even computed. */
  minSampleSize?: number;
  /** Correlation magnitude below this is reported as none. */
  correlationFloor?: number;
}

const DEFAULT_OPTIONS: Required<ContentAnalysisOptions> = { minSampleSize: 5, correlationFloor: 0.3 };

export function analyzeContentPatterns(
  snapshots: PerformanceSnapshot[],
  featuresOf: (snapshot: PerformanceSnapshot) => ContentFeatures | undefined,
  outcomeOf: (snapshot: PerformanceSnapshot) => number | undefined = (snapshot) => snapshot.metrics.averagePercentageViewed,
  options: ContentAnalysisOptions = {},
): ContentAnalysis {
  const opts = { ...DEFAULT_OPTIONS, ...options };
  const rows: Array<{ features: Record<string, FeatureValue>; outcome: number; videoId: string }> = [];

  for (const snapshot of snapshots) {
    const features = featuresOf(snapshot);
    const outcome = outcomeOf(snapshot);
    if (!features || outcome === undefined) continue;
    rows.push({ features: features.features, outcome, videoId: features.videoId });
  }

  const featureNames = new Set<string>();
  for (const row of rows) {
    for (const name of Object.keys(row.features)) featureNames.add(name);
  }

  const patterns: ContentPattern[] = [];
  for (const name of featureNames) {
    const numericRows = rows.filter((row) => typeof row.features[name] === 'number').map((row) => ({ value: row.features[name] as number, outcome: row.outcome }));
    if (numericRows.length > 0) {
      if (numericRows.length < opts.minSampleSize) continue;
      const values = numericRows.map((row) => row.value);
      const outcomes = numericRows.map((row) => row.outcome);
      const correlation = pearson(values, outcomes);

      let note: string;
      if (numericRows.length < opts.minSampleSize * 2) {
        note = `correlation ${correlation.toFixed(2)} on ${numericRows.length} videos: small sample, treat as exploratory`;
      } else if (Math.abs(correlation) < opts.correlationFloor) {
        note = `no meaningful correlation between ${name} and the outcome (${correlation.toFixed(2)})`;
      } else {
        note = `correlation ${correlation.toFixed(2)} between ${name} and the outcome across ${numericRows.length} videos; correlation only, not causation`;
      }

      patterns.push({
        feature: name,
        correlation: Math.round(correlation * 100) / 100,
        sampleSize: numericRows.length,
        causalClaim: false,
        note,
      });
      continue;
    }

    // String features (hook type, title structure, thumbnail metadata):
    // compare group means, report the observed spread, never causation.
    const stringRows = rows.filter((row) => typeof row.features[name] === 'string');
    if (stringRows.length < opts.minSampleSize) continue;
    const groups = new Map<string, number[]>();
    for (const row of stringRows) {
      const value = String(row.features[name]);
      const bucket = groups.get(value) ?? [];
      bucket.push(row.outcome);
      groups.set(value, bucket);
    }
    if (groups.size < 2) continue;
    const groupMeans = [...groups.values()].map((bucket) => mean(bucket)!);
    const spread = Math.max(...groupMeans) - Math.min(...groupMeans);
    const sd = standardDeviation(stringRows.map((row) => row.outcome)) ?? 1;
    const effectSize = Math.max(-1, Math.min(1, spread / (2 * sd)));
    const groupsLabel = [...groups.entries()].map(([value, bucket]) => `${value} (${bucket.length})`).join(', ');
    patterns.push({
      feature: name,
      correlation: Math.round(effectSize * 100) / 100,
      sampleSize: stringRows.length,
      causalClaim: false,
      note: `${name} group means differ by ${spread.toFixed(1)} outcome points across ${groupsLabel}; association only, not causation`,
    });
  }

  patterns.sort((a, b) => Math.abs(b.correlation) - Math.abs(a.correlation));

  return contentAnalysisSchema.parse({
    schemaVersion: '1.0.0',
    channelId: snapshots[0]?.channelId ?? 'unknown',
    patterns,
    analyzedAt: new Date().toISOString(),
  });
}

/** Pearson correlation between two numeric series. */
export function pearson(x: number[], y: number[]): number {
  if (x.length !== y.length || x.length < 2) return 0;
  const xMean = mean(x)!;
  const yMean = mean(y)!;
  let numerator = 0;
  let xSquares = 0;
  let ySquares = 0;
  for (let i = 0; i < x.length; i += 1) {
    const xDelta = x[i]! - xMean;
    const yDelta = y[i]! - yMean;
    numerator += xDelta * yDelta;
    xSquares += xDelta * xDelta;
    ySquares += yDelta * yDelta;
  }
  if (xSquares === 0 || ySquares === 0) return 0;
  return numerator / Math.sqrt(xSquares * ySquares);
}

/** Group-mean comparison helper: outcome mean per feature bucket. */
export function outcomeByFeature(rows: Array<{ features: Record<string, FeatureValue>; outcome: number }>, feature: string): Array<{ value: string; mean: number; sampleSize: number; sd?: number }> {
  const groups = new Map<string, number[]>();
  for (const row of rows) {
    const value = String(row.features[feature] ?? '');
    const bucket = groups.get(value) ?? [];
    bucket.push(row.outcome);
    groups.set(value, bucket);
  }
  const result: Array<{ value: string; mean: number; sampleSize: number; sd?: number }> = [];
  for (const [value, outcomes] of groups) {
    const sd = standardDeviation(outcomes);
    result.push({ value, mean: mean(outcomes)!, sampleSize: outcomes.length, ...(sd !== undefined ? { sd } : {}) });
  }
  return result.sort((a, b) => b.mean - a.mean);
}
