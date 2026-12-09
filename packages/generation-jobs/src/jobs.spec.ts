import { describe, expect, it, vi } from 'vitest';
import { GenerationJobError, GenerationJobService } from './jobs.js';

describe('GenerationJobService', () => {
  it('blocks jobs whose estimate exceeds the caller job limit before persistence or enqueue', async () => {
    const store = { createWithReservation: vi.fn(), get: vi.fn(), list: vi.fn() } as never;
    const queue = { enqueueSubmit: vi.fn() };
    const estimator = { estimate: () => 0.12 };
    const service = new GenerationJobService(store, queue, estimator);
    await expect(service.create({
      organizationId: 'org-a',
      projectId: 'project-a',
      createdBy: 'user-a',
      idempotencyKey: 'request-12345678',
      provider: 'higgsfield',
      model: 'minimax/h3-lite/text-to-video',
      mode: 'text-to-video',
      request: { prompt: 'A cinematic establishing shot', durationSeconds: 5 },
      estimatedCostUsd: 0.12,
      maxCostUsd: 0.1,
    })).rejects.toBeInstanceOf(GenerationJobError);
    expect(queue.enqueueSubmit).not.toHaveBeenCalled();
  });
});
