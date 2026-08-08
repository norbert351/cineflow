import { describe, expect, it } from 'vitest';
import { CollectionScheduler } from './collection.js';
import { assessSnapshot, findApiGaps, findDuplicates, hasExplicitTimezone } from './data-quality.js';
import { makeSnapshot } from '@cineflow/performance';

function snapshot(overrides: Record<string, unknown> = {}) {
  return makeSnapshot({
    snapshotId: 'q-1', videoId: 'v1', channelId: 'chan-a', platform: 'youtube',
    publishedAt: '2026-06-01T10:00:00Z', window: '28d',
    metrics: { impressions: 1000, views: 100, averageViewDurationMs: 60_000, averagePercentageViewed: 40, watchTimeMs: 6_000_000 },
    retentionCurve: [{ timeMs: 0, value: 100 }],
    capturedAt: '2026-06-28T10:00:00Z', source: 'spec',
    ...overrides,
  });
}

describe('data quality', () => {
  it('flags missing metrics as warnings, never as zeros', () => {
    const report = assessSnapshot(snapshot({ metrics: { impressions: 1000 } }));
    expect(report.issues.some((issue) => issue.code === 'MISSING_METRIC')).toBe(true);
    const missing = report.issues.find((issue) => issue.code === 'MISSING_METRIC');
    expect(missing?.message).toContain('not treating it as zero');
  });

  it('flags invalid ranges as errors', () => {
    const report = assessSnapshot(snapshot({ metrics: { impressions: 1000, views: 100, averageViewDurationMs: 60_000, averagePercentageViewed: 140, watchTimeMs: 1 } }));
    expect(report.clean).toBe(false);
    expect(report.issues.some((issue) => issue.code === 'INVALID_METRIC')).toBe(true);
  });

  it('flags delayed metrics', () => {
    const report = assessSnapshot(snapshot({ window: '24h', capturedAt: '2026-06-20T10:00:00Z' }));
    expect(report.issues.some((issue) => issue.code === 'DELAYED_METRICS')).toBe(true);
  });

  it('flags inconsistent timestamps', () => {
    const report = assessSnapshot(snapshot({ publishedAt: '2026-06-28T10:00:00Z', capturedAt: '2026-06-01T10:00:00Z' }));
    expect(report.issues.some((issue) => issue.code === 'INCONSISTENT_TIMESTAMP')).toBe(true);
  });

  it('flags partial traffic source datasets', () => {
    const report = assessSnapshot(snapshot({ trafficSources: [{ source: 'browse', share: 0.4 }] }));
    expect(report.issues.some((issue) => issue.code === 'PARTIAL_DATASET')).toBe(true);
  });

  it('detects duplicate snapshots', () => {
    const original = snapshot();
    const duplicates = findDuplicates([original, { ...original, snapshotId: 'q-2' }]);
    expect(duplicates.length).toBe(1);
  });

  it('detects API gaps across windows', () => {
    const gaps = findApiGaps([snapshot({ window: '7d' })]);
    expect(gaps[0]?.missingWindows).toContain('28d');
    expect(gaps[0]?.missingWindows).toContain('lifetime');
  });

  it('requires explicit timezone offsets', () => {
    expect(hasExplicitTimezone(snapshot())).toBe(true);
    // The zod schema rejects naive timestamps at parse time; the guard is
    // defense in depth for already-parsed snapshots.
    const naive = { ...snapshot(), capturedAt: '2026-06-28T10:00:00' } as Parameters<typeof hasExplicitTimezone>[0];
    expect(hasExplicitTimezone(naive)).toBe(false);
  });
});

describe('collection jobs', () => {
  it('succeeds on the first attempt', async () => {
    let calls = 0;
    const scheduler = new CollectionScheduler({ fetch: async () => { calls += 1; return snapshot(); } });
    const job = scheduler.enqueue('v1', 'chan-a', '7d');
    const result = await scheduler.runJob(job.jobId);
    expect(result.status).toBe('succeeded');
    expect(calls).toBe(1);
  });

  it('retries retryable failures with backoff and gives up after max attempts', async () => {
    let calls = 0;
    const scheduler = new CollectionScheduler(
      {
        fetch: async () => {
          calls += 1;
          const error = new Error('quota exceeded');
          (error as unknown as { status: number }).status = 429;
          throw error;
        },
      },
      { maxAttempts: 2, backoffMs: 1 },
    );
    const job = scheduler.enqueue('v1', 'chan-a', '7d');
    const result = await scheduler.runJob(job.jobId);
    expect(result.status).toBe('failed');
    expect(calls).toBe(2);
    expect(result.lastError).toContain('quota');
  });

  it('does not retry non-retryable failures', async () => {
    let calls = 0;
    const scheduler = new CollectionScheduler({
      fetch: async () => {
        calls += 1;
        throw new Error('bad request');
      },
    }, { maxAttempts: 3, backoffMs: 1 });
    const job = scheduler.enqueue('v1', 'chan-a', '7d');
    const result = await scheduler.runJob(job.jobId);
    expect(result.status).toBe('failed');
    expect(calls).toBe(1);
  });

  it('skips already-stored windows in incremental mode', async () => {
    let calls = 0;
    const scheduler = new CollectionScheduler(
      { fetch: async () => { calls += 1; return snapshot(); } },
      { incremental: true },
      async () => true,
    );
    const job = scheduler.enqueue('v1', 'chan-a', '7d');
    const result = await scheduler.runJob(job.jobId);
    expect(result.status).toBe('succeeded');
    expect(calls).toBe(0);
  });

  it('manual refresh bypasses incremental dedupe', async () => {
    let calls = 0;
    const scheduler = new CollectionScheduler(
      { fetch: async () => { calls += 1; return snapshot(); } },
      { incremental: true },
      async () => true,
    );
    const job = scheduler.enqueue('v1', 'chan-a', '7d');
    await scheduler.refresh(job.jobId);
    expect(calls).toBe(1);
  });
});
