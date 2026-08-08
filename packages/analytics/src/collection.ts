import type { MetricsWindow, PerformanceSnapshot } from '@cineflow/shared';

/**
 * Analytics collection (Phase 14). Synchronization jobs with retry, backoff
 * and incremental deltas. Collection never touches credentials: providers
 * resolve them from the environment at call time.
 */

export interface AnalyticsFetchInput {
  videoId: string;
  channelId: string;
  window: MetricsWindow;
}

export interface AnalyticsFetcher {
  /** Fetch one window for one video. Throws retryable errors with a status. */
  fetch(input: AnalyticsFetchInput): Promise<PerformanceSnapshot>;
}

export interface CollectionJob {
  jobId: string;
  videoId: string;
  channelId: string;
  window: MetricsWindow;
  attempts: number;
  status: 'pending' | 'running' | 'succeeded' | 'failed';
  lastError?: string;
  nextRunAt?: string;
}

export interface CollectionOptions {
  maxAttempts: number;
  /** Base backoff in ms; doubles per retry with jitter. */
  backoffMs: number;
  /** Only fetch windows not already stored (incremental sync). */
  incremental: boolean;
}

export const DEFAULT_COLLECTION_OPTIONS: CollectionOptions = { maxAttempts: 3, backoffMs: 5000, incremental: true };

export class CollectionScheduler {
  private readonly fetcher: AnalyticsFetcher;
  private readonly options: CollectionOptions;
  private readonly jobs = new Map<string, CollectionJob>();
  private readonly alreadyStored: (input: AnalyticsFetchInput) => Promise<boolean>;

  constructor(
    fetcher: AnalyticsFetcher,
    options: Partial<CollectionOptions> = {},
    alreadyStored: (input: AnalyticsFetchInput) => Promise<boolean> = async () => false,
  ) {
    this.fetcher = fetcher;
    this.options = { ...DEFAULT_COLLECTION_OPTIONS, ...options };
    this.alreadyStored = alreadyStored;
  }

  /** Enqueue a window for collection. Returns the job. */
  enqueue(videoId: string, channelId: string, window: MetricsWindow, now = new Date()): CollectionJob {
    const jobId = `col:${videoId}:${window}:${now.toISOString()}`;
    const job: CollectionJob = {
      jobId,
      videoId,
      channelId,
      window,
      attempts: 0,
      status: 'pending',
      nextRunAt: now.toISOString(),
    };
    this.jobs.set(jobId, job);
    return job;
  }

  list(): CollectionJob[] {
    return [...this.jobs.values()].map((job) => ({ ...job }));
  }

  /** Run a single job with retry + exponential backoff. */
  async runJob(jobId: string, now = new Date()): Promise<CollectionJob> {
    const job = this.jobs.get(jobId);
    if (!job) throw new Error(`unknown collection job ${jobId}`);
    if (job.status === 'succeeded') return job;

    if (this.options.incremental) {
      const stored = await this.alreadyStored({ videoId: job.videoId, channelId: job.channelId, window: job.window });
      if (stored) {
        const done: CollectionJob = { ...job, status: 'succeeded', attempts: job.attempts + 1 };
        this.jobs.set(jobId, done);
        return done;
      }
    }

    let current: CollectionJob = { ...job, status: 'running', attempts: job.attempts + 1 };
    for (let attempt = 0; attempt < this.options.maxAttempts; attempt += 1) {
      current = { ...current, attempts: attempt + 1, status: 'running' };
      this.jobs.set(jobId, current);
      try {
        await this.fetcher.fetch({ videoId: current.videoId, channelId: current.channelId, window: current.window });
        const done: CollectionJob = { ...current, status: 'succeeded' };
        this.jobs.set(jobId, done);
        return done;
      } catch (error) {
        const retryable = isRetryable(error);
        const message = error instanceof Error ? error.message : String(error);
        current = { ...current, lastError: message };
        this.jobs.set(jobId, current);
        if (!retryable || attempt >= this.options.maxAttempts - 1) {
          const failed: CollectionJob = { ...current, status: 'failed' };
          this.jobs.set(jobId, failed);
          return failed;
        }
        // Exponential backoff with jitter: base * 2^attempt * (0.5..1.5)
        const delay = this.options.backoffMs * 2 ** attempt * (0.5 + Math.random());
        current.nextRunAt = new Date(now.getTime() + delay).toISOString();
      }
    }
    const failed: CollectionJob = { ...current, status: 'failed' };
    this.jobs.set(jobId, failed);
    return failed;
  }

  /** Run all pending jobs. Returns successes and failures. */
  async runAll(now = new Date()): Promise<{ succeeded: CollectionJob[]; failed: CollectionJob[] }> {
    const succeeded: CollectionJob[] = [];
    const failed: CollectionJob[] = [];
    for (const job of this.jobs.values()) {
      const result = await this.runJob(job.jobId, now);
      if (result.status === 'succeeded') succeeded.push(result);
      else failed.push(result);
    }
    return { succeeded, failed };
  }

  /** Manual refresh: force re-fetch even when the window is already stored. */
  async refresh(jobId: string): Promise<CollectionJob> {
    const previous = this.options.incremental;
    this.options.incremental = false;
    try {
      return await this.runJob(jobId);
    } finally {
      this.options.incremental = previous;
    }
  }
}

function isRetryable(error: unknown): boolean {
  if (typeof error === 'object' && error !== null && 'status' in error) {
    const status = (error as { status: number }).status;
    if (status === 408 || status === 429 || status >= 500) return true;
  }
  return /timeout|econnreset|connection reset|quota/i.test(String(error));
}
