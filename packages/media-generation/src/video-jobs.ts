import type { VideoGenProvider, VideoGenRequest, VideoGenerationJob as ProviderVideoJob } from '@cineflow/providers';

export interface VideoGenerationJob {
  jobId: string;
  organizationId: string;
  projectId: string;
  createdBy: string;
  idempotencyKey: string;
  provider: string;
  model: string;
  request: VideoGenRequest;
  status: ProviderVideoJob['status'] | 'submitting';
  estimatedCostUsd: number;
  usageRecorded?: boolean;
  providerJob?: ProviderVideoJob;
  error?: { code: string; message: string; retryable: boolean };
  createdAt: string;
  updatedAt: string;
  completedAt?: string;
}

export interface VideoGenerationStore {
  create(input: Omit<VideoGenerationJob, 'jobId' | 'status' | 'createdAt' | 'updatedAt'>): Promise<{ job: VideoGenerationJob; replayed: boolean }>;
  get(organizationId: string, jobId: string): Promise<VideoGenerationJob | undefined>;
  findByIdempotency(organizationId: string, idempotencyKey: string): Promise<VideoGenerationJob | undefined>;
  list(organizationId: string, projectId?: string): Promise<VideoGenerationJob[]>;
  update(organizationId: string, jobId: string, patch: Partial<VideoGenerationJob>): Promise<VideoGenerationJob>;
}

export interface VideoGenerationCostPolicy {
  estimate(provider: string, model: string, request: VideoGenRequest): number;
  authorize(organizationId: string, estimatedCostUsd: number, maxCostUsd: number): Promise<void>;
  record?(organizationId: string, job: ProviderVideoJob, request: VideoGenRequest, estimatedCostUsd: number): Promise<void>;
}

export class InMemoryVideoGenerationStore implements VideoGenerationStore {
  private readonly jobs = new Map<string, VideoGenerationJob>();
  private readonly idempotency = new Map<string, string>();
  private sequence = 0;

  async create(input: Omit<VideoGenerationJob, 'jobId' | 'status' | 'createdAt' | 'updatedAt'>) {
    const key = input.organizationId + ':' + input.idempotencyKey;
    const existingId = this.idempotency.get(key);
    if (existingId) {
      const existing = this.jobs.get(existingId);
      if (existing) return { job: structuredClone(existing), replayed: true };
    }
    const now = new Date().toISOString();
    const job: VideoGenerationJob = {
      ...structuredClone(input),
      jobId: 'vid_' + (++this.sequence).toString(36),
      status: 'submitting',
      createdAt: now,
      updatedAt: now,
    };
    this.jobs.set(job.jobId, job);
    this.idempotency.set(key, job.jobId);
    return { job: structuredClone(job), replayed: false };
  }

  async get(organizationId: string, jobId: string) {
    const job = this.jobs.get(jobId);
    return job?.organizationId === organizationId ? structuredClone(job) : undefined;
  }

  async findByIdempotency(organizationId: string, idempotencyKey: string) {
    const jobId = this.idempotency.get(organizationId + ':' + idempotencyKey);
    return jobId ? this.get(organizationId, jobId) : undefined;
  }

  async list(organizationId: string, projectId?: string) {
    return [...this.jobs.values()]
      .filter((job) => job.organizationId === organizationId && (!projectId || job.projectId === projectId))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((job) => structuredClone(job));
  }

  async update(organizationId: string, jobId: string, patch: Partial<VideoGenerationJob>) {
    const current = await this.get(organizationId, jobId);
    if (!current) throw new Error('video generation job not found');
    const updated = { ...current, ...structuredClone(patch), updatedAt: new Date().toISOString() };
    this.jobs.set(jobId, updated);
    return structuredClone(updated);
  }
}

/** Provider-neutral async video job service shared by REST, Studio and MCP. */
export class VideoGenerationService {
  constructor(
    private readonly store: VideoGenerationStore,
    private readonly providers: { get(id: string): VideoGenProvider },
    private readonly policy: VideoGenerationCostPolicy,
  ) {}

  async submit(input: {
    organizationId: string;
    projectId: string;
    createdBy: string;
    idempotencyKey: string;
    provider: string;
    model: string;
    request: VideoGenRequest;
    maxCostUsd: number;
  }) {
    if (input.idempotencyKey.length < 8) throw new Error('an idempotency key of at least 8 characters is required');
    if (!input.request.prompt.trim()) throw new Error('video prompt is required');
    if (!Number.isFinite(input.request.durationSeconds) || input.request.durationSeconds < 2 || input.request.durationSeconds > 30) {
      throw new Error('video duration must be between 2 and 30 seconds');
    }
    if (input.request.mode === 'image-to-video' && !input.request.referenceImageUrls?.[0]) {
      throw new Error('image-to-video requires a reference image URL');
    }
    const existing = await this.store.findByIdempotency(input.organizationId, input.idempotencyKey);
    if (existing) {
      if (existing.providerJob && !existing.usageRecorded && this.policy.record) {
        await this.policy.record(input.organizationId, existing.providerJob, existing.request, existing.estimatedCostUsd);
        const job = await this.store.update(input.organizationId, existing.jobId, { usageRecorded: true });
        return { job, replayed: true };
      }
      return { job: existing, replayed: true };
    }
    const estimate = this.policy.estimate(input.provider, input.model, input.request);
    if (!Number.isFinite(estimate) || estimate < 0) throw new Error('invalid video cost estimate');
    if (estimate > input.maxCostUsd) throw new Error('estimated video cost exceeds the request limit');
    await this.policy.authorize(input.organizationId, estimate, input.maxCostUsd);
    const created = await this.store.create({
      organizationId: input.organizationId,
      projectId: input.projectId,
      createdBy: input.createdBy,
      idempotencyKey: input.idempotencyKey,
      provider: input.provider,
      model: input.model,
      request: input.request,
      estimatedCostUsd: estimate,
    });
    if (created.replayed) {
      if (created.job.providerJob && !created.job.usageRecorded && this.policy.record) {
        await this.policy.record(input.organizationId, created.job.providerJob, created.job.request, created.job.estimatedCostUsd);
        const job = await this.store.update(input.organizationId, created.job.jobId, { usageRecorded: true });
        return { job, replayed: true };
      }
      return created;
    }
    let providerJob: ProviderVideoJob;
    try {
      providerJob = await this.providers.get(input.provider).submit({ ...input.request, model: input.model });
    } catch (error) {
      // A timeout, connection reset, or provider 5xx can happen after the
      // provider accepted the request but before its request_id reached us.
      // Keep the durable job in "submitting" so an idempotent client retry
      // cannot accidentally submit a second paid generation. Only a provider
      // response explicitly classified as non-retryable is terminal.
      const retryable = Boolean(error && typeof error === 'object'
        && 'retryable' in error && (error as { retryable?: unknown }).retryable === true);
      const job = await this.store.update(input.organizationId, created.job.jobId, {
        status: retryable ? 'submitting' : 'failed',
        error: {
          code: retryable ? 'VIDEO_SUBMISSION_UNCERTAIN' : 'VIDEO_SUBMISSION_REJECTED',
          message: error instanceof Error ? error.message : 'video submission failed',
          retryable,
        },
        ...(!retryable ? { completedAt: new Date().toISOString() } : {}),
      });
      return { job, replayed: false };
    }
    const job = await this.store.update(input.organizationId, created.job.jobId, {
      providerJob,
      status: providerJob.status,
      estimatedCostUsd: providerJob.estimatedCostUsd ?? estimate,
      ...(providerJob.status === 'succeeded' || providerJob.status === 'failed' || providerJob.status === 'cancelled'
        ? { completedAt: new Date().toISOString() } : {}),
    });
    if (this.policy.record) {
      await this.policy.record(input.organizationId, providerJob, input.request, job.estimatedCostUsd);
      const recordedJob = await this.store.update(input.organizationId, job.jobId, { usageRecorded: true });
      return { job: recordedJob, replayed: false };
    }
    return { job, replayed: false };
  }

  async get(organizationId: string, jobId: string) {
    const job = await this.store.get(organizationId, jobId);
    if (!job) throw new Error('video generation job not found');
    if (!job.providerJob || ['succeeded','failed','cancelled'].includes(job.status)) return job;
    const providerJob = await this.providers.get(job.provider).getJob(job.providerJob);
    return this.store.update(organizationId, jobId, {
      providerJob,
      status: providerJob.status,
      ...(providerJob.status === 'succeeded' || providerJob.status === 'failed' || providerJob.status === 'cancelled'
        ? { completedAt: new Date().toISOString() } : {}),
    });
  }

  async attachAsset(organizationId: string, jobId: string, assetId: string) {
    const job = await this.store.get(organizationId, jobId);
    if (!job) throw new Error('video generation job not found');
    if (job.status !== 'succeeded' || !job.providerJob?.outputUrl) {
      throw new Error('a completed provider video output is required before attaching an asset');
    }
    return this.store.update(organizationId, jobId, {
      providerJob: { ...job.providerJob, assetId },
    });
  }

  list(organizationId: string, projectId?: string) {
    return this.store.list(organizationId, projectId);
  }

  async cancel(organizationId: string, jobId: string) {
    const job = await this.store.get(organizationId, jobId);
    if (!job) throw new Error('video generation job not found');
    if (['succeeded','failed','cancelled'].includes(job.status)) return job;
    if (job.providerJob) await this.providers.get(job.provider).cancel?.(job.providerJob);
    return this.store.update(organizationId, jobId, {
      status: 'cancelled',
      ...(job.providerJob ? { providerJob: { ...job.providerJob, status: 'cancelled' } } : {}),
      completedAt: new Date().toISOString(),
    });
  }
}
