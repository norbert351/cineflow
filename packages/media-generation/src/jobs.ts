export interface ImageGenRequest { prompt: string; aspectRatio?: 'landscape' | 'portrait' | 'square'; width?: number; height?: number; negativePrompt?: string; referenceImageUrls?: string[]; resolution?: string; seed?: number; }
export interface ImageGenProvider { generate(request: ImageGenRequest): Promise<{ url: string; providerItemId: string; mimeType?: string; width?: number; height?: number }>; }

export type ImageJobStatus = 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled';

export interface ImageGenerationJob {
  jobId: string;
  organizationId: string;
  projectId: string;
  createdBy: string;
  idempotencyKey: string;
  provider: string;
  model: string;
  request: ImageGenRequest;
  status: ImageJobStatus;
  estimatedCostUsd: number;
  actualCostUsd?: number;
  output?: { url: string; mimeType?: string; width?: number; height?: number; providerItemId: string; assetId?: string };
  error?: { code: string; message: string; retryable: boolean };
  createdAt: string;
  updatedAt: string;
  completedAt?: string;
}

export interface ImageGenerationStore {
  create(input: Omit<ImageGenerationJob, 'jobId' | 'status' | 'createdAt' | 'updatedAt'>): Promise<{ job: ImageGenerationJob; replayed: boolean }>;
  get(organizationId: string, jobId: string): Promise<ImageGenerationJob | undefined>;
  findByIdempotency(organizationId: string, idempotencyKey: string): Promise<ImageGenerationJob | undefined>;
  list(organizationId: string, projectId?: string): Promise<ImageGenerationJob[]>;
  claim(organizationId: string, jobId: string): Promise<boolean>;
  complete(organizationId: string, jobId: string, output: NonNullable<ImageGenerationJob['output']>, actualCostUsd?: number): Promise<ImageGenerationJob>;
  fail(organizationId: string, jobId: string, error: NonNullable<ImageGenerationJob['error']>): Promise<ImageGenerationJob>;
  retry(organizationId: string, jobId: string, error: NonNullable<ImageGenerationJob['error']>): Promise<ImageGenerationJob>;
  cancel(organizationId: string, jobId: string): Promise<ImageGenerationJob>;
}

export interface ImageGenerationQueue {
  enqueue(jobId: string, organizationId: string): Promise<void>;
}

export interface ImageCostPolicy {
  estimate(provider: string, model: string, request: ImageGenRequest): number;
  authorize(organizationId: string, estimatedCostUsd: number, maxCostUsd: number): Promise<void>;
}

export class InMemoryImageGenerationStore implements ImageGenerationStore {
  private readonly jobs = new Map<string, ImageGenerationJob>();
  private readonly idempotency = new Map<string, string>();
  private sequence = 0;

  async create(input: Omit<ImageGenerationJob, 'jobId' | 'status' | 'createdAt' | 'updatedAt'>) {
    const key = input.organizationId + ':' + input.idempotencyKey;
    const existingId = this.idempotency.get(key);
    if (existingId) return { job: structuredClone(this.jobs.get(existingId)!), replayed: true };
    const now = new Date().toISOString();
    const job: ImageGenerationJob = {
      ...structuredClone(input),
      jobId: 'img_' + (++this.sequence).toString(36),
      status: 'queued',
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

  async claim(organizationId: string, jobId: string) {
    const job = await this.get(organizationId, jobId);
    if (!job || job.status !== 'queued') return false;
    this.jobs.set(jobId, { ...job, status: 'running', updatedAt: new Date().toISOString() });
    return true;
  }

  async complete(organizationId: string, jobId: string, output: NonNullable<ImageGenerationJob['output']>, actualCostUsd?: number) {
    const job = await this.require(organizationId, jobId);
    if (job.status !== 'running') return job;
    const updated = { ...job, status: 'succeeded' as const, output, ...(actualCostUsd !== undefined ? { actualCostUsd } : {}), completedAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
    this.jobs.set(jobId, updated);
    return structuredClone(updated);
  }

  async fail(organizationId: string, jobId: string, error: NonNullable<ImageGenerationJob['error']>) {
    const job = await this.require(organizationId, jobId);
    if (job.status !== 'running') return job;
    const updated = { ...job, status: 'failed' as const, error, completedAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
    this.jobs.set(jobId, updated);
    return structuredClone(updated);
  }

  async retry(organizationId: string, jobId: string, error: NonNullable<ImageGenerationJob['error']>) {
    const job = await this.require(organizationId, jobId);
    if (job.status !== 'running') return job;
    const updated = { ...job, status: 'queued' as const, error, updatedAt: new Date().toISOString() };
    this.jobs.set(jobId, updated);
    return structuredClone(updated);
  }

  async cancel(organizationId: string, jobId: string) {
    const job = await this.require(organizationId, jobId);
    if (job.status === 'succeeded' || job.status === 'failed') return job;
    const updated = { ...job, status: 'cancelled' as const, completedAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
    this.jobs.set(jobId, updated);
    return structuredClone(updated);
  }

  private async require(organizationId: string, jobId: string) {
    const job = await this.get(organizationId, jobId);
    if (!job) throw new Error('image generation job not found');
    return job;
  }
}

/** REST, MCP and Studio should call this same service. */
export class ImageGenerationService {
  constructor(
    private readonly store: ImageGenerationStore,
    private readonly queue: ImageGenerationQueue,
    private readonly policy: ImageCostPolicy,
  ) {}

  async create(input: {
    organizationId: string; projectId: string; createdBy: string; idempotencyKey: string;
    provider: string; model: string; request: ImageGenRequest; maxCostUsd: number;
  }) {
    if (input.idempotencyKey.length < 8) throw new Error('an idempotency key of at least 8 characters is required');
    if (!input.request.prompt.trim()) throw new Error('image prompt is required');
    if (input.request.prompt.length > 12000) throw new Error('image prompt is too long');
    if ((input.request.referenceImageUrls?.length ?? 0) > 10) throw new Error('a maximum of 10 reference images is supported');
    for (const reference of input.request.referenceImageUrls ?? []) {
      let url: URL;
      try { url = new URL(reference); } catch { throw new Error('reference images must be valid HTTPS URLs'); }
      if (url.protocol !== 'https:') throw new Error('reference images must use HTTPS');
    }
    const existing = await this.store.findByIdempotency(input.organizationId, input.idempotencyKey);
    if (existing) {
      // Repair the database-to-Redis enqueue gap on an idempotent retry.
      // Queue IDs are deterministic, so a duplicate enqueue is safe.
      if (existing.status === 'queued') await this.queue.enqueue(existing.jobId, input.organizationId);
      return { job: existing, replayed: true };
    }
    const estimate = this.policy.estimate(input.provider, input.model, input.request);
    if (!Number.isFinite(estimate) || estimate < 0) throw new Error('invalid image cost estimate');
    if (estimate > input.maxCostUsd) throw new Error('estimated image cost exceeds the request limit');
    await this.policy.authorize(input.organizationId, estimate, input.maxCostUsd);
    const result = await this.store.create({
      organizationId: input.organizationId,
      projectId: input.projectId,
      createdBy: input.createdBy,
      idempotencyKey: input.idempotencyKey,
      provider: input.provider,
      model: input.model,
      request: input.request,
      estimatedCostUsd: estimate,
    });
    if (!result.replayed) await this.queue.enqueue(result.job.jobId, input.organizationId);
    return result;
  }

  async get(organizationId: string, jobId: string) {
    const job = await this.store.get(organizationId, jobId);
    if (!job) throw new Error('image generation job not found');
    return job;
  }

  list(organizationId: string, projectId?: string) {
    return this.store.list(organizationId, projectId);
  }

  cancel(organizationId: string, jobId: string) {
    return this.store.cancel(organizationId, jobId);
  }
}

export class ImageGenerationWorker {
  constructor(private readonly store: ImageGenerationStore, private readonly providers: { get(id: string): ImageGenProvider }) {}

  async process(organizationId: string, jobId: string, retryAllowed = false) {
    const job = await this.store.get(organizationId, jobId);
    if (!job || !(await this.store.claim(organizationId, jobId))) return job;
    try {
      const provider = this.providers.get(job.provider);
      const result = await provider.generate(job.request);
      return this.store.complete(organizationId, jobId, {
        url: result.url,
        providerItemId: result.providerItemId,
        mimeType: result.mimeType,
        width: result.width,
        height: result.height,
      });
    } catch (error) {
      const retryable = Boolean(error && typeof error === 'object' && 'retryable' in error && (error as { retryable?: unknown }).retryable === true);
      const failure = {
        code: 'IMAGE_GENERATION_FAILED',
        message: error instanceof Error ? error.message : 'image generation failed',
        retryable,
      };
      if (retryable && retryAllowed) {
        await this.store.retry(organizationId, jobId, failure);
        throw error;
      }
      return this.store.fail(organizationId, jobId, failure);
    }
  }
}
