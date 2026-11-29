import { withDerivedMetrics, comparisonLabel, mean, outliers } from '@cineflow/metrics';
import type { ChannelBaseline, Experiment, MetricId, MetricsWindow, PerformanceSnapshot } from '@cineflow/shared';
import { channelBaselineSchema, experimentSchema, performanceSnapshotSchema } from '@cineflow/shared';

/**
 * Performance model (Phase 14). Snapshots are IMMUTABLE: every measurement
 * window is stored once and never overwritten. Baselines are rolling and
 * configurable. Experiments track A/B outcomes with confidence, never with
 * tiny-sample certainty.
 */

export interface SnapshotStore {
  /** Append-only. Rejects a snapshot that already exists for the same id. */
  store(snapshot: PerformanceSnapshot): Promise<PerformanceSnapshot>;
  get(snapshotId: string): Promise<PerformanceSnapshot | undefined>;
  listForVideo(videoId: string): Promise<PerformanceSnapshot[]>;
  listForChannel(channelId: string): Promise<PerformanceSnapshot[]>;
}

export class InMemorySnapshotStore implements SnapshotStore {
  private readonly snapshots = new Map<string, PerformanceSnapshot>();

  async store(snapshot: PerformanceSnapshot): Promise<PerformanceSnapshot> {
    const parsed = performanceSnapshotSchema.parse(snapshot);
    const existing = this.snapshots.get(parsed.snapshotId);
    if (existing) {
      throw new Error(`snapshot ${parsed.snapshotId} already exists; snapshots are immutable`);
    }
    this.snapshots.set(parsed.snapshotId, structuredClone(parsed));
    return structuredClone(parsed);
  }

  async get(snapshotId: string): Promise<PerformanceSnapshot | undefined> {
    const snapshot = this.snapshots.get(snapshotId);
    return snapshot ? structuredClone(snapshot) : undefined;
  }

  async listForVideo(videoId: string): Promise<PerformanceSnapshot[]> {
    return [...this.snapshots.values()].filter((snapshot) => snapshot.videoId === videoId).map((snapshot) => structuredClone(snapshot));
  }

  async listForChannel(channelId: string): Promise<PerformanceSnapshot[]> {
    return [...this.snapshots.values()].filter((snapshot) => snapshot.channelId === channelId).map((snapshot) => structuredClone(snapshot));
  }
}

/** Build a validated snapshot, filling derived metrics and normalizing. */
export function makeSnapshot(input: {
  snapshotId: string;
  videoId: string;
  channelId: string;
  platform: string;
  publishedAt: string;
  window: MetricsWindow;
  metrics: Record<string, number>;
  trafficSources?: Array<{ source: string; share: number }>;
  retentionCurve: Array<{ timeMs: number; value: number }>;
  capturedAt: string;
  source: string;
}): PerformanceSnapshot {
  return performanceSnapshotSchema.parse({
    schemaVersion: '1.0.0',
    snapshotId: input.snapshotId,
    videoId: input.videoId,
    channelId: input.channelId,
    platform: input.platform,
    publishedAt: input.publishedAt,
    window: input.window,
    metrics: withDerivedMetrics(input.metrics),
    trafficSources: input.trafficSources ?? [],
    retentionCurve: input.retentionCurve,
    capturedAt: input.capturedAt,
    source: input.source,
  });
}

export interface BaselineOptions {
  /** Defaults to 28d. */
  window?: MetricsWindow;
  /** Rolling window: only snapshots captured within the last N days count. */
  lookbackDays?: number;
  /** Minimum snapshots required before a baseline carries confidence. */
  minSampleSize?: number;
}

const DEFAULT_OPTIONS: Required<BaselineOptions> = { window: '28d', lookbackDays: 90, minSampleSize: 5 };

export class ChannelBaselineCalculator {
  private readonly options: Required<BaselineOptions>;

  constructor(options: BaselineOptions = {}) {
    this.options = { ...DEFAULT_OPTIONS, ...options };
  }

  /** Rolling baseline from a channel's snapshots. Never uses other channels. */
  async calculate(channelId: string, store: SnapshotStore, now?: Date): Promise<ChannelBaseline> {
    const all = await store.listForChannel(channelId);
    const refNow = now ?? (all.length > 0
      ? new Date(Math.max(...all.map((s) => new Date(s.capturedAt).getTime())))
      : new Date());
    const cutoff = new Date(refNow.getTime() - this.options.lookbackDays * 86_400_000);
    const eligible = all
      .filter((snapshot) => snapshot.window === this.options.window)
      .filter((snapshot) => new Date(snapshot.capturedAt) >= cutoff);
    if (eligible.length === 0) {
      return channelBaselineSchema.parse({
        schemaVersion: '1.0.0', channelId, window: this.options.window, metrics: {},
        sampleSize: 0, calculatedAt: refNow.toISOString(),
      });
    }
    const metricIds = new Set<MetricId>();
    for (const snapshot of eligible) {
      for (const key of Object.keys(snapshot.metrics)) {
        metricIds.add(key as MetricId);
      }
    }
    const metrics: Record<string, number> = {};
    for (const metric of metricIds) {
      const values = eligible
        .map((snapshot) => snapshot.metrics[metric])
        .filter((value): value is number => value !== undefined);
      const avg = mean(values);
      if (avg !== undefined) {
        metrics[metric] = avg;
      }
    }
    return channelBaselineSchema.parse({
      schemaVersion: '1.0.0', channelId, window: this.options.window, metrics,
      sampleSize: eligible.length, calculatedAt: refNow.toISOString(),
    });
  }

  /** True when a baseline has enough samples to be worth comparing against. */
  hasEnoughSamples(baseline: ChannelBaseline): boolean {
    return baseline.sampleSize >= this.options.minSampleSize;
  }
}

/** Compare one snapshot against the channel baseline. Windows must be compatible. */
export function compareToBaseline(snapshot: PerformanceSnapshot, baseline: ChannelBaseline): {
  label: string;
  deltas: Record<string, number>;
  sampleSize: number;
} {
  const label = comparisonLabel(snapshot.window, baseline.window);
  const deltas: Record<string, number> = {};
  for (const [metric, baselineValue] of Object.entries(baseline.metrics)) {
    const actual = snapshot.metrics[metric as MetricId];
    if (actual === undefined || baselineValue === 0) continue;
    deltas[metric] = (actual - baselineValue) / baselineValue;
  }
  return { label, deltas, sampleSize: baseline.sampleSize };
}

/** Flag snapshots whose metrics look like outliers vs the channel's own history. */
export function outlierMetrics(snapshots: PerformanceSnapshot[]): Array<{ snapshotId: string; metric: string; value: number; peers: number[] }> {
  const findings: Array<{ snapshotId: string; metric: string; value: number; peers: number[] }> = [];
  const metricIds = new Set<MetricId>();
  for (const snapshot of snapshots) {
    for (const key of Object.keys(snapshot.metrics)) metricIds.add(key as MetricId);
  }
  for (const metric of metricIds) {
    const values = snapshots.map((snapshot) => snapshot.metrics[metric]).filter((v): v is number => v !== undefined);
    const flagged = new Set(outliers(values));
    for (const snapshot of snapshots) {
      const value = snapshot.metrics[metric];
      if (value !== undefined && flagged.has(value)) {
        findings.push({ snapshotId: snapshot.snapshotId, metric, value, peers: values });
      }
    }
  }
  return findings;
}

export class ExperimentTracker {
  private readonly experiments = new Map<string, Experiment>();

  register(experiment: Experiment): Experiment {
    const parsed = experimentSchema.parse(experiment);
    this.experiments.set(parsed.experimentId, parsed);
    return parsed;
  }

  get(experimentId: string): Experiment | undefined {
    const experiment = this.experiments.get(experimentId);
    return experiment ? { ...experiment } : undefined;
  }

  /** Record the outcome. Confidence is capped by sample size discipline. */
  conclude(experimentId: string, result: string, sampleSize: number): Experiment {
    const experiment = this.experiments.get(experimentId);
    if (!experiment) throw new Error(`unknown experiment ${experimentId}`);
    const confidence = sampleSize >= 30 ? 'high' : sampleSize >= 10 ? 'medium' : sampleSize >= 3 ? 'low' : 'none';
    const updated: Experiment = {
      ...experiment,
      endedAt: new Date().toISOString(),
      result,
      sampleSize,
      confidence,
    };
    this.experiments.set(experimentId, updated);
    return updated;
  }
}
