import { CineflowError, ErrorCode } from '@cineflow/shared';
import { describe, expect, it, vi } from 'vitest';
import {
  buildJobOptions,
  buildQueueOptions,
  buildWorkerOptions,
  classifyFailure,
  flowChildrenForStageJobs,
  moveToDeadLetter,
  shouldDeadLetter,
} from './bullmq-helpers.js';
import { buildStageJobData } from './job-types.js';
import { QUEUE_REGISTRY } from './registry.js';

const BUDGET = { maxTokens: 40000, maxCostUsd: 0.2 };

describe('bullmq helpers', () => {
  it('maps retry policy to attempts and backoff', () => {
    const def = QUEUE_REGISTRY.assert('q.research');
    const opts = buildJobOptions(def);
    expect(opts.attempts).toBe(3);
    expect(opts.backoff).toEqual({ type: 'exponential', delay: 2000, jitter: 100 });
  });

  it('no backoff when the policy says none', () => {
    const def = QUEUE_REGISTRY.assert('q.dlq');
    const opts = buildJobOptions(def);
    expect(opts.attempts).toBe(1);
    expect(opts.backoff).toBeUndefined();
  });

  it('carries priority, delay, parent and jobId through', () => {
    const def = QUEUE_REGISTRY.assert('q.seo');
    const opts = buildJobOptions(def, {
      priority: 10,
      delayMs: 5000,
      parent: { id: 'parent-1', queue: 'q.script' },
      jobId: 'prod:x:seo:0',
    });
    expect(opts.priority).toBe(10);
    expect(opts.delay).toBe(5000);
    expect(opts.parent).toEqual({ id: 'parent-1', queue: 'q.script' });
    expect(opts.jobId).toBe('prod:x:seo:0');
  });

  it('defaults priority to the queue definition', () => {
    const def = QUEUE_REGISTRY.assert('q.thumbnail');
    expect(buildJobOptions(def).priority).toBe(def.priority);
  });

  it('queue options embed the default job options', () => {
    const def = QUEUE_REGISTRY.assert('q.render');
    const opts = buildQueueOptions(def, { host: 'redis', port: 6379 });
    expect(opts.connection).toEqual({ host: 'redis', port: 6379 });
    expect(opts.defaultJobOptions?.attempts).toBe(5);
  });

  it('worker options carry concurrency and the timeout as lock duration', () => {
    const def = QUEUE_REGISTRY.assert('q.asset-collection');
    const opts = buildWorkerOptions(def, { host: 'redis', port: 6379 });
    expect(opts.concurrency).toBe(4);
    expect(opts.lockDuration).toBe(600_000);
  });

  it('classifies retryable, permanent and unknown failures', () => {
    expect(classifyFailure(new CineflowError(ErrorCode.PROVIDER_TIMEOUT, 't')).retryable).toBe(true);
    expect(classifyFailure(new CineflowError(ErrorCode.SCHEMA_OUTPUT_INVALID, 's'))).toEqual({
      retryable: false,
      code: 'SCHEMA_OUTPUT_INVALID',
    });
    expect(classifyFailure(new Error('boom'))).toEqual({ retryable: true, code: 'UNKNOWN_ERROR' });
    expect(classifyFailure('nope')).toEqual({ retryable: true, code: 'NON_ERROR_REJECTION' });
  });

  it('permanent codes dead-letter', () => {
    expect(shouldDeadLetter(ErrorCode.BUDGET_EXCEEDED)).toBe(true);
    expect(shouldDeadLetter(ErrorCode.PROVIDER_TIMEOUT)).toBe(false);
  });

  it('flow children carry deterministic job ids', () => {
    const data = buildStageJobData({
      productionId: 'prod_x',
      stage: 'seo',
      runIndex: 0,
      payload: {},
      budget: BUDGET,
    });
    const children = flowChildrenForStageJobs([data]);
    expect(children).toHaveLength(1);
    expect(children[0]!.name).toBe('seo');
    expect(children[0]!.opts?.jobId).toBe('prod:prod_x:seo:0');
  });
});

describe('dead-letter queue', () => {
  it('moves a failed job to the dlq with a stable id and full payload', async () => {
    const add = vi.fn().mockResolvedValue({ id: 'x' });
    const dlq = { add } as never;
    const job = { id: 'prod:p:script:0', data: { productionId: 'p', stage: 'script' } };
    const id = await moveToDeadLetter({
      dlq,
      originalQueueName: 'q.script',
      originalJob: job,
      productionId: 'p',
      stage: 'script',
      error: new CineflowError(ErrorCode.SCHEMA_OUTPUT_INVALID, 'bad output'),
      failedAt: new Date('2026-08-05T00:00:00.000Z'),
    });
    expect(id).toBe('dlq:q.script:prod:p:script:0');
    expect(add).toHaveBeenCalledTimes(1);
    const call = add.mock.calls[0]!;
    const [jobId, entry, opts] = call;
    expect(jobId).toBe(id);
    expect(entry.originalQueue).toBe('q.script');
    expect(entry.error).toEqual({ code: 'SCHEMA_OUTPUT_INVALID', message: 'bad output', retryable: false });
    expect(entry.payload).toEqual({ productionId: 'p', stage: 'script' });
    expect(opts.jobId).toBe(id);
  });

  it('a second move of the same job produces the same id', async () => {
    const add = vi.fn().mockResolvedValue({ id: 'x' });
    const job = { id: 'j1', data: {} };
    const id1 = await moveToDeadLetter({
      dlq: { add } as never,
      originalQueueName: 'q.webhooks',
      originalJob: job,
      error: new Error('boom'),
    });
    const id2 = await moveToDeadLetter({
      dlq: { add } as never,
      originalQueueName: 'q.webhooks',
      originalJob: job,
      error: new Error('boom'),
    });
    expect(id1).toBe(id2);
  });
});
