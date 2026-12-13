import { describe, expect, it, vi } from 'vitest';
import { ImageGenerationService, ImageGenerationWorker, InMemoryImageGenerationStore } from './jobs.js';

describe('image generation jobs', () => {
  it('creates idempotent jobs and enqueues only once', async () => {
    const store = new InMemoryImageGenerationStore();
    const queue = { enqueue: vi.fn() };
    const authorize = vi.fn();
    const policy = { estimate: () => 0.054, authorize };
    const service = new ImageGenerationService(store, queue, policy);
    const input = {
      organizationId: 'org-a', projectId: 'project-a', createdBy: 'user-a',
      idempotencyKey: 'image-request-0001', provider: 'byteplus',
      model: 'seedream-v5',
      request: { prompt: 'Cinematic aerial view of a coastal city', aspectRatio: 'landscape' as const },
      maxCostUsd: 0.1,
    };
    const first = await service.create(input);
    const replay = await service.create(input);
    expect(first.job.jobId).toBe(replay.job.jobId);
    expect(replay.replayed).toBe(true);
    expect(queue.enqueue).toHaveBeenCalledTimes(2);
    expect(authorize).toHaveBeenCalledOnce();
  });

  it('repairs a failed queue enqueue when the client retries the same idempotency key', async () => {
    const store = new InMemoryImageGenerationStore();
    const queue = { enqueue: vi.fn().mockRejectedValueOnce(new Error('redis unavailable')).mockResolvedValue(undefined) };
    const service = new ImageGenerationService(store, queue, { estimate: () => 0.04, authorize: vi.fn() });
    const input = {
      organizationId: 'org-a', projectId: 'project-a', createdBy: 'user-a',
      idempotencyKey: 'image-recovery-0001', provider: 'byteplus', model: 'seedream-v5',
      request: { prompt: 'A cinematic frame' }, maxCostUsd: 0.1,
    };
    await expect(service.create(input)).rejects.toThrow('redis unavailable');
    const replay = await service.create(input);
    expect(replay.replayed).toBe(true);
    expect(replay.job.status).toBe('queued');
    expect(queue.enqueue).toHaveBeenCalledTimes(2);
  });

  it('rejects requests over their cost limit before creating a job', async () => {
    const store = new InMemoryImageGenerationStore();
    const queue = { enqueue: vi.fn() };
    const service = new ImageGenerationService(store, queue, { estimate: () => 0.2, authorize: vi.fn() });
    await expect(service.create({
      organizationId: 'org-a', projectId: 'project-a', createdBy: 'user-a',
      idempotencyKey: 'image-request-0002', provider: 'byteplus', model: 'seedream-v5',
      request: { prompt: 'A shot' }, maxCostUsd: 0.1,
    })).rejects.toThrow(/exceeds/);
    expect(await store.list('org-a')).toHaveLength(0);
    expect(queue.enqueue).not.toHaveBeenCalled();
  });

  it('returns transient image failures to the queue before terminal failure', async () => {
    const store = new InMemoryImageGenerationStore();
    const created = await store.create({
      organizationId: 'org-a', projectId: 'project-a', createdBy: 'user-a',
      idempotencyKey: 'image-retry-0001', provider: 'byteplus', model: 'seedream-v5',
      request: { prompt: 'A cinematic frame' }, estimatedCostUsd: 0.04,
    });
    const transient = Object.assign(new Error('provider temporarily unavailable'), { retryable: true });
    const provider = { generate: vi.fn().mockRejectedValue(transient) };
    const worker = new ImageGenerationWorker(store, { get: () => provider });
    await expect(worker.process('org-a', created.job.jobId, true)).rejects.toThrow('provider temporarily unavailable');
    expect((await store.get('org-a', created.job.jobId))?.status).toBe('queued');
    const final = await worker.process('org-a', created.job.jobId, false);
    expect(final?.status).toBe('failed');
  });

  it('runs provider generation asynchronously and isolates jobs by tenant', async () => {
    const store = new InMemoryImageGenerationStore();
    const created = await store.create({
      organizationId: 'org-a', projectId: 'project-a', createdBy: 'user-a',
      idempotencyKey: 'image-request-0003', provider: 'byteplus', model: 'seedream-v5',
      request: { prompt: 'A cinematic frame' }, estimatedCostUsd: 0.054,
    });
    const provider = { generate: vi.fn().mockResolvedValue({
      provider: 'byteplus', providerItemId: 'provider-1', kind: 'image',
      url: 'https://cdn.example/image.png', downloadUrl: 'https://cdn.example/image.png',
      license: 'standard', mimeType: 'image/png', tags: [], score: 7,
    }) };
    const worker = new ImageGenerationWorker(store, { get: () => provider });
    const result = await worker.process('org-a', created.job.jobId);
    expect(result?.status).toBe('succeeded');
    expect(await store.get('org-b', created.job.jobId)).toBeUndefined();
  });
});
