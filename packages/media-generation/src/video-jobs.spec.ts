import { describe, expect, it, vi } from 'vitest';
import { InMemoryVideoGenerationStore, VideoGenerationService } from './video-jobs.js';

describe('video generation jobs', () => {
  it('submits once per organization idempotency key and records estimated usage', async () => {
    const provider = {
      submit: vi.fn().mockResolvedValue({
        providerJobId: 'fal-job-1', provider: 'fal', model: 'minimax/h3-max-turbo/image-to-video',
        status: 'queued', statusUrl: 'https://queue.fal.run/status', cancelUrl: 'https://queue.fal.run/cancel',
        outputUrl: 'https://queue.fal.run/result', estimatedCostUsd: 0.075,
      }),
      getJob: vi.fn(),
      cancel: vi.fn(),
    };
    const record = vi.fn();
    const authorize = vi.fn();
    const service = new VideoGenerationService(
      new InMemoryVideoGenerationStore(),
      { get: () => provider },
      { estimate: (_p, _m, req) => req.durationSeconds * 0.015, authorize, record },
    );
    const input = {
      organizationId: 'org-a', projectId: 'project-a', createdBy: 'agent-a',
      idempotencyKey: 'video-request-0001', provider: 'fal',
      model: 'minimax/h3-max-turbo/image-to-video',
      request: { mode: 'image-to-video' as const, prompt: 'Animate the frame', durationSeconds: 5, referenceImageUrls: ['https://cdn.example.test/frame.png'] },
      maxCostUsd: 0.1,
    };
    const first = await service.submit(input);
    const replay = await service.submit(input);
    expect(first.job.status).toBe('queued');
    expect(replay.job.jobId).toBe(first.job.jobId);
    expect(replay.replayed).toBe(true);
    expect(provider.submit).toHaveBeenCalledOnce();
    expect(record).toHaveBeenCalledOnce();
    expect(authorize).toHaveBeenCalledOnce();
  });

  it('blocks a video request above its cost ceiling before provider submission', async () => {
    const provider = { submit: vi.fn(), getJob: vi.fn(), cancel: vi.fn() };
    const service = new VideoGenerationService(
      new InMemoryVideoGenerationStore(),
      { get: () => provider },
      { estimate: (_p, _m, req) => req.durationSeconds * 0.015, authorize: vi.fn(), record: vi.fn() },
    );
    await expect(service.submit({
      organizationId: 'org-a', projectId: 'project-a', createdBy: 'agent-a',
      idempotencyKey: 'video-request-0002', provider: 'fal',
      model: 'minimax/h3-max-turbo/text-to-video',
      request: { mode: 'text-to-video', prompt: 'A scene', durationSeconds: 10 },
      maxCostUsd: 0.1,
    })).rejects.toThrow('exceeds');
    expect(provider.submit).not.toHaveBeenCalled();
  });

  it('keeps ambiguous provider acceptance in submitting state and never resubmits on idempotent replay', async () => {
    const transient = Object.assign(new Error('provider request timed out'), { retryable: true });
    const provider = { submit: vi.fn().mockRejectedValue(transient), getJob: vi.fn(), cancel: vi.fn() };
    const service = new VideoGenerationService(
      new InMemoryVideoGenerationStore(),
      { get: () => provider },
      { estimate: () => 0.075, authorize: vi.fn(), record: vi.fn() },
    );
    const input = {
      organizationId: 'org-a', projectId: 'project-a', createdBy: 'agent-a',
      idempotencyKey: 'video-ambiguous-0001', provider: 'fal',
      model: 'minimax/h3-max-turbo/text-to-video',
      request: { mode: 'text-to-video' as const, prompt: 'A scene', durationSeconds: 5 },
      maxCostUsd: 0.1,
    };
    const first = await service.submit(input);
    const replay = await service.submit(input);
    expect(first.job.status).toBe('submitting');
    expect(first.job.error?.code).toBe('VIDEO_SUBMISSION_UNCERTAIN');
    expect(first.job.error?.retryable).toBe(true);
    expect(replay.job.jobId).toBe(first.job.jobId);
    expect(replay.job.status).toBe('submitting');
    expect(provider.submit).toHaveBeenCalledOnce();
  });

  it('marks an explicitly rejected provider submission as terminal', async () => {
    const rejected = Object.assign(new Error('invalid provider request'), { retryable: false });
    const provider = { submit: vi.fn().mockRejectedValue(rejected), getJob: vi.fn(), cancel: vi.fn() };
    const service = new VideoGenerationService(
      new InMemoryVideoGenerationStore(),
      { get: () => provider },
      { estimate: () => 0.075, authorize: vi.fn(), record: vi.fn() },
    );
    const result = await service.submit({
      organizationId: 'org-a', projectId: 'project-a', createdBy: 'agent-a',
      idempotencyKey: 'video-rejected-0001', provider: 'fal',
      model: 'minimax/h3-max-turbo/text-to-video',
      request: { mode: 'text-to-video', prompt: 'A scene', durationSeconds: 5 },
      maxCostUsd: 0.1,
    });
    expect(result.job.status).toBe('failed');
    expect(result.job.error?.code).toBe('VIDEO_SUBMISSION_REJECTED');
    expect(result.job.completedAt).toBeTruthy();
  });

  it('polls provider state and supports cancellation', async () => {
    const provider = {
      submit: vi.fn().mockResolvedValue({ providerJobId: 'fal-job-2', provider: 'fal', model: 'minimax/h3-max-turbo/text-to-video', status: 'queued' }),
      getJob: vi.fn().mockResolvedValue({ providerJobId: 'fal-job-2', provider: 'fal', status: 'succeeded', outputUrl: 'https://cdn.example.test/out.mp4' }),
      cancel: vi.fn(),
    };
    const service = new VideoGenerationService(
      new InMemoryVideoGenerationStore(),
      { get: () => provider },
      { estimate: () => 0.075, authorize: vi.fn(), record: vi.fn() },
    );
    const created = await service.submit({
      organizationId: 'org-a', projectId: 'project-a', createdBy: 'agent-a',
      idempotencyKey: 'video-request-0003', provider: 'fal',
      model: 'minimax/h3-max-turbo/text-to-video',
      request: { mode: 'text-to-video', prompt: 'A scene', durationSeconds: 5 },
      maxCostUsd: 0.1,
    });
    const completed = await service.get('org-a', created.job.jobId);
    expect(completed.status).toBe('succeeded');
    expect(completed.providerJob?.outputUrl).toBe('https://cdn.example.test/out.mp4');
    const cancelled = await service.cancel('org-a', created.job.jobId);
    expect(cancelled.status).toBe('succeeded');
    expect(provider.cancel).not.toHaveBeenCalled();
  });
});
