import { z } from 'zod';
import type { VideoGenProvider, VideoGenRequest, VideoGenerationJob } from '@cineflow/providers';

export const generationJobStatusSchema = z.enum([
  'queued', 'submitting', 'running', 'succeeded', 'failed', 'cancelled', 'needs_attention',
]);
export type GenerationJobStatus = z.infer<typeof generationJobStatusSchema>;

export const generationJobInputSchema = z.object({
  organizationId: z.string().min(1),
  projectId: z.string().min(1),
  productionId: z.string().optional(),
  createdBy: z.string().min(1),
  idempotencyKey: z.string().min(8).max(200),
  provider: z.string().min(1),
  model: z.string().min(1),
  mode: z.enum(['image', 'text-to-video', 'image-to-video', 'reference-to-video']),
  request: z.record(z.string(), z.unknown()),
  estimatedCostUsd: z.number().nonnegative(),
  maxCostUsd: z.number().positive(),
  maxAttempts: z.number().int().min(1).max(10).default(3),
}).strict();
export type CreateGenerationJobInput = z.input<typeof generationJobInputSchema>;

export interface GenerationJobRecord {
  jobId: string;
  organizationId: string;
  projectId: string;
  productionId?: string;
  createdBy: string;
  idempotencyKey: string;
  provider: string;
  model: string;
  mode: CreateGenerationJobInput['mode'];
  request: Record<string, unknown>;
  status: GenerationJobStatus;
  providerJobId?: string;
  providerStatusUrl?: string;
  providerCancelUrl?: string;
  outputUrl?: string;
  error?: { code: string; message: string; retryable: boolean };
  estimatedCostUsd: number;
  reservedCostUsd: number;
  actualCostUsd?: number;
  attemptCount: number;
  maxAttempts: number;
  createdAt: string;
  updatedAt: string;
  completedAt?: string;
}

export interface GenerationJobStore {
  /** Must atomically enforce unique (organizationId, idempotencyKey), reserve spend and create the job. */
  createWithReservation(input: Omit<GenerationJobRecord, 'jobId' | 'status' | 'attemptCount' | 'createdAt' | 'updatedAt'>): Promise<{ job: GenerationJobRecord; replayed: boolean }>;
  get(organizationId: string, jobId: string): Promise<GenerationJobRecord | undefined>;
  list(organizationId: string, projectId?: string): Promise<GenerationJobRecord[]>;
  /** Atomic queued -> submitting transition. */
  claimSubmission(organizationId: string, jobId: string): Promise<boolean>;
  attachProviderJob(organizationId: string, jobId: string, providerJob: VideoGenerationJob): Promise<GenerationJobRecord>;
  updateProviderState(organizationId: string, jobId: string, providerJob: VideoGenerationJob): Promise<GenerationJobRecord>;
  fail(organizationId: string, jobId: string, error: NonNullable<GenerationJobRecord['error']>): Promise<GenerationJobRecord>;
  cancel(organizationId: string, jobId: string): Promise<GenerationJobRecord>;
  /** Must atomically settle actual spend or release the reservation. */
  settle(organizationId: string, jobId: string, actualCostUsd: number): Promise<GenerationJobRecord>;
  release(organizationId: string, jobId: string): Promise<GenerationJobRecord>;
  listRecoverable(limit: number): Promise<GenerationJobRecord[]>;
}

export interface GenerationQueue {
  enqueueSubmit(jobId: string): Promise<void>;
  enqueuePoll(jobId: string, delayMs: number): Promise<void>;
}

export interface GenerationProviderResolver {
  get(provider: string): VideoGenProvider;
}

export interface GenerationCostEstimator {
  estimate(provider: string, model: string, mode: CreateGenerationJobInput['mode'], request: Record<string, unknown>): number;
}

export class GenerationJobError extends Error {
  constructor(readonly code: string, message: string, readonly retryable = false) {
    super(message);
  }
}

/**
 * Application service shared by REST, MCP and the Studio. Persistence is
 * deliberately injected. A production adapter must implement atomic
 * reservation, uniqueness and state transitions in PostgreSQL.
 */
export class GenerationJobService {
  constructor(
    private readonly store: GenerationJobStore,
    private readonly queue: GenerationQueue,
    private readonly estimator: GenerationCostEstimator,
  ) {}

  async create(raw: CreateGenerationJobInput): Promise<{ job: GenerationJobRecord; replayed: boolean }> {
    const input = generationJobInputSchema.parse(raw);
    const estimate = this.estimator.estimate(input.provider, input.model, input.mode, input.request);
    if (!Number.isFinite(estimate) || estimate < 0) {
      throw new GenerationJobError('INVALID_ESTIMATE', 'generation cost estimate is invalid');
    }
    if (estimate > input.maxCostUsd) {
      throw new GenerationJobError('COST_LIMIT_EXCEEDED', 'estimated generation cost exceeds the job limit');
    }
    const result = await this.store.createWithReservation({
      organizationId: input.organizationId,
      projectId: input.projectId,
      ...(input.productionId ? { productionId: input.productionId } : {}),
      createdBy: input.createdBy,
      idempotencyKey: input.idempotencyKey,
      provider: input.provider,
      model: input.model,
      mode: input.mode,
      request: input.request,
      estimatedCostUsd: estimate,
      reservedCostUsd: Math.min(input.maxCostUsd, estimate),
      maxAttempts: input.maxAttempts ?? 3,
    });
    if (!result.replayed) await this.queue.enqueueSubmit(result.job.jobId);
    return result;
  }

  async get(organizationId: string, jobId: string): Promise<GenerationJobRecord> {
    const job = await this.store.get(organizationId, jobId);
    if (!job) throw new GenerationJobError('NOT_FOUND', 'generation job not found');
    return job;
  }

  async list(organizationId: string, projectId?: string): Promise<GenerationJobRecord[]> {
    return this.store.list(organizationId, projectId);
  }

  async cancel(organizationId: string, jobId: string): Promise<GenerationJobRecord> {
    const job = await this.get(organizationId, jobId);
    if (['succeeded', 'failed', 'cancelled'].includes(job.status)) return job;
    if (job.providerJobId) {
      const provider = this.providers.get(job.provider);
      if (provider.cancel) {
        await provider.cancel({
          providerJobId: job.providerJobId,
          ...(job.providerCancelUrl ? { cancelUrl: job.providerCancelUrl } : {}),
        });
      }
    }
    const cancelled = await this.store.cancel(organizationId, jobId);
    return this.store.release(organizationId, jobId).catch(() => cancelled);
  }

  private get providers(): GenerationProviderResolver {
    if (!this.providerResolver) throw new GenerationJobError('PROVIDER_NOT_CONFIGURED', 'generation provider resolver is not configured');
    return this.providerResolver;
  }
  private providerResolver?: GenerationProviderResolver;

  /** Bind provider resolution separately so API-facing code need not expose credentials. */
  bindProviders(resolver: GenerationProviderResolver): this {
    this.providerResolver = resolver;
    return this;
  }
}

/** Worker entry point. Provider submission and polling are separate queue jobs. */
export class GenerationJobWorker {
  constructor(
    private readonly store: GenerationJobStore,
    private readonly queue: GenerationQueue,
    private readonly providers: GenerationProviderResolver,
    private readonly pollDelayMs = 3000,
  ) {}

  async submit(organizationId: string, jobId: string): Promise<GenerationJobRecord | undefined> {
    const job = await this.store.get(organizationId, jobId);
    if (!job || job.status !== 'queued') return job;
    if (!(await this.store.claimSubmission(organizationId, jobId))) return this.store.get(organizationId, jobId);
    try {
      const provider = this.providers.get(job.provider);
      const request = job.request as unknown as VideoGenRequest;
      const providerJob = await provider.submit({ ...request, model: job.model });
      const updated = await this.store.attachProviderJob(organizationId, jobId, providerJob);
      if (providerJob.status === 'succeeded') {
        return this.store.settle(organizationId, jobId, providerJob.estimatedCostUsd ?? job.estimatedCostUsd);
      }
      if (providerJob.status === 'failed') {
        return this.store.fail(organizationId, jobId, providerJob.error ?? { code: 'PROVIDER_FAILED', message: 'provider generation failed', retryable: false });
      }
      await this.queue.enqueuePoll(jobId, this.pollDelayMs);
      return updated;
    } catch (error) {
      const message = error instanceof Error ? error.message : 'provider submission failed';
      return this.store.fail(organizationId, jobId, { code: 'SUBMISSION_FAILED', message, retryable: true });
    }
  }

  async poll(organizationId: string, jobId: string): Promise<GenerationJobRecord | undefined> {
    const job = await this.store.get(organizationId, jobId);
    if (!job || !job.providerJobId || !['running', 'submitting'].includes(job.status)) return job;
    const provider = this.providers.get(job.provider);
    const providerJob = await provider.getJob({
      providerJobId: job.providerJobId,
      ...(job.providerStatusUrl ? { statusUrl: job.providerStatusUrl } : {}),
    });
    const updated = await this.store.updateProviderState(organizationId, jobId, providerJob);
    if (providerJob.status === 'succeeded') {
      return this.store.settle(organizationId, jobId, providerJob.estimatedCostUsd ?? job.estimatedCostUsd);
    }
    if (providerJob.status === 'failed') {
      return this.store.fail(organizationId, jobId, providerJob.error ?? { code: 'PROVIDER_FAILED', message: 'provider generation failed', retryable: false });
    }
    if (providerJob.status !== 'cancelled') await this.queue.enqueuePoll(jobId, this.pollDelayMs);
    return updated;
  }

  /** Recovery must never resubmit an ambiguous SUBMITTING job without a provider id. */
  async recover(limit = 100): Promise<{ requeued: number; attention: number }> {
    const jobs = await this.store.listRecoverable(limit);
    let requeued = 0;
    let attention = 0;
    for (const job of jobs) {
      if (job.status === 'queued') {
        await this.queue.enqueueSubmit(job.jobId);
        requeued += 1;
      } else if (job.providerJobId) {
        await this.queue.enqueuePoll(job.jobId, 0);
        requeued += 1;
      } else if (job.status === 'submitting') {
        await this.store.fail(job.organizationId, job.jobId, {
          code: 'SUBMISSION_OUTCOME_UNKNOWN',
          message: 'provider submission may have succeeded before the worker stopped. Manual reconciliation is required to avoid duplicate spend.',
          retryable: false,
        });
        attention += 1;
      }
    }
    return { requeued, attention };
  }
}
