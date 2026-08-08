import type { CtrAnalysis, CtrPattern, PerformanceSnapshot } from '@cineflow/shared';
import { ctrAnalysisSchema } from '@cineflow/shared';

/**
 * CTR analysis (Phase 14). CTR is NEVER evaluated in isolation: impressions
 * and average percentage viewed (retention) always accompany it. The four
 * quadrant patterns are hypotheses about the funnel, never verdicts.
 */

export interface CtrAnalysisOptions {
  /** Minimum impressions before a pattern is classified at all. */
  minImpressions?: number;
  /** CTR above this fraction counts as high. */
  highCtr?: number;
  /** Average percentage viewed above this counts as high retention. */
  highRetention?: number;
}

const DEFAULT_OPTIONS: Required<CtrAnalysisOptions> = { minImpressions: 500, highCtr: 0.05, highRetention: 45 };

const HYPOTHESES: Record<CtrPattern, { hypothesis: string; evidence: CtrAnalysis['evidence'] }> = {
  'high-ctr-low-retention': { hypothesis: 'possible expectation mismatch: packaging promises more than the video delivers', evidence: 'inferred' },
  'low-ctr-high-retention': { hypothesis: 'possible packaging problem: the video retains well but packaging under-sells it', evidence: 'inferred' },
  'high-ctr-high-retention': { hypothesis: 'packaging and content aligned; candidate healthy pattern', evidence: 'observed' },
  'low-ctr-low-retention': { hypothesis: 'weak funnel overall: neither packaging nor retention stands out', evidence: 'inferred' },
};

export function classifyCtrPattern(snapshot: PerformanceSnapshot, options: CtrAnalysisOptions = {}): CtrPattern | undefined {
  const opts = { ...DEFAULT_OPTIONS, ...options };
  const impressions = snapshot.metrics.impressions;
  const ctr = snapshot.metrics.ctr;
  const retention = snapshot.metrics.averagePercentageViewed;
  if (impressions === undefined || ctr === undefined || retention === undefined) {
    return undefined;
  }
  if (impressions < opts.minImpressions) {
    // Never evaluate CTR in isolation or on tiny samples.
    return undefined;
  }
  const highCtr = ctr >= opts.highCtr;
  const highRetention = retention >= opts.highRetention;
  if (highCtr && !highRetention) return 'high-ctr-low-retention';
  if (!highCtr && highRetention) return 'low-ctr-high-retention';
  if (highCtr && highRetention) return 'high-ctr-high-retention';
  return 'low-ctr-low-retention';
}

export function analyzeCtr(snapshot: PerformanceSnapshot, options: CtrAnalysisOptions = {}): CtrAnalysis | undefined {
  const pattern = classifyCtrPattern(snapshot, options);
  const impressions = snapshot.metrics.impressions;
  const ctr = snapshot.metrics.ctr;
  const retention = snapshot.metrics.averagePercentageViewed;
  if (!pattern || impressions === undefined || ctr === undefined || retention === undefined) {
    return undefined;
  }
  const meta = HYPOTHESES[pattern];
  return ctrAnalysisSchema.parse({
    schemaVersion: '1.0.0',
    snapshotId: snapshot.snapshotId,
    pattern,
    impressions,
    ctr,
    averagePercentageViewed: retention,
    hypothesis: meta.hypothesis,
    evidence: meta.evidence,
  });
}

/** Summarize the funnel across snapshots: always alongside impressions. */
export function ctrSummary(snapshots: PerformanceSnapshot[]): Array<{ videoId: string; window: string; impressions: number; ctr: number; pattern: CtrPattern | undefined }> {
  return snapshots.map((snapshot) => ({
    videoId: snapshot.videoId,
    window: snapshot.window,
    impressions: snapshot.metrics.impressions ?? 0,
    ctr: snapshot.metrics.ctr ?? 0,
    pattern: classifyCtrPattern(snapshot),
  }));
}
