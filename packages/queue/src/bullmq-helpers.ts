/**
 * BullMQ helpers. Thin, typed wrappers that translate queue definitions into
 * BullMQ options, so workers and producers never deal with raw config. All
 * option building is pure and unit tested; the constructors only touch Redis
 * when they are called against a live connection.
 */

import { CineflowError, type ErrorCode } from '@cineflow/shared';
import {
  FlowProducer,
  Job,
  Queue,
  Worker,
  type ConnectionOptions,
  type DefaultJobOptions,
  type JobsOptions,
  type ParentOptions,
  type Processor,
  type QueueOptions,
  type WorkerOptions,
} from 'bullmq';
import { dlqEntrySchema, jobIdFor, type StageJobData } from './job-types.js';
import { DLQ_QUEUE_NAME } from './queue-names.js';
import type { QueueDefinition } from './queue-definition.js';
import { QUEUE_REGISTRY } from './registry.js';
import { isPermanentErrorCode, isRetryableErrorCode } from './retry.js';

/** Map a retry policy onto BullMQ job options. */
export function buildJobOptions(
  def: QueueDefinition,
  opts?: { priority?: number; delayMs?: number; parent?: ParentOptions; jobId?: string },
): JobsOptions {
  const retry = def.retry;
  const backoff: JobsOptions['backoff'] =
    retry.backoff === 'none'
      ? undefined
      : {
          type: retry.backoff,
          delay: retry.baseDelayMs,
          // BullMQ jitter is a percentage of the delay, 0..100.
          jitter: retry.jitter ? 100 : 0,
        };
  return {
    attempts: retry.maxAttempts,
    backoff,
    priority: opts?.priority ?? def.priority,
    delay: opts?.delayMs,
    parent: opts?.parent,
    jobId: opts?.jobId,
    removeOnComplete: { age: 3600, count: 1000 },
    removeOnFail: { age: 7 * 86400, count: 10_000 },
  };
}

/** Queue options derived from a queue definition. */
export function buildQueueOptions(def: QueueDefinition, connection: ConnectionOptions): QueueOptions {
  return {
    connection,
    defaultJobOptions: buildJobOptions(def) as DefaultJobOptions,
  };
}

/** Worker options derived from a queue definition. */
export function buildWorkerOptions(
  def: QueueDefinition,
  connection: ConnectionOptions,
  extra?: Partial<WorkerOptions>,
): WorkerOptions {
  return {
    connection,
    concurrency: def.concurrency,
    lockDuration: def.timeoutSeconds * 1000,
    stalledInterval: 30_000,
    ...extra,
  };
}

/** Create a queue for a queue definition. */
export function createQueue(def: QueueDefinition, connection: ConnectionOptions) {
  return new Queue(def.name, buildQueueOptions(def, connection));
}

/** Create a worker for a queue definition. */
export function createWorker(
  def: QueueDefinition,
  processor: Processor,
  connection: ConnectionOptions,
  extra?: Partial<WorkerOptions>,
) {
  return new Worker(def.name, processor, buildWorkerOptions(def, connection, extra));
}

/** FlowProducer for parent/child job graphs (docs/08 section 8 idempotency). */
export function createFlowProducer(connection: ConnectionOptions) {
  return new FlowProducer({ connection });
}

/**
 * Add a stage job to a queue with a deterministic job id. Duplicate enqueues
 * of the same production/stage/runIndex collapse because the id is stable.
 * Returns the job id that was used. The queue's retry policy, priority and
 * timeout come from its registry definition, never from caller arguments.
 */
export async function enqueueStageJob(
  queue: Queue,
  data: StageJobData,
  opts?: { priority?: number; delayMs?: number; parent?: ParentOptions },
): Promise<string> {
  const def = QUEUE_REGISTRY.assert(queue.name);
  const jobId = jobIdFor(data.productionId, data.stage, data.runIndex);
  const options = buildJobOptions(def, { ...opts, jobId });
  await queue.add(jobId, data, options);
  return jobId;
}

/**
 * Children for a FlowProducer tree: one child per stage job. Parent/child
 * relationships let a worker block until its dependencies finish, which is
 * how BullMQ backs DAG-shaped fan-out.
 */
export function flowChildrenForStageJobs(jobs: StageJobData[]): FlowProducerChild[] {
  return jobs.map((data) => ({
    name: data.stage,
    data,
    opts: { jobId: jobIdFor(data.productionId, data.stage, data.runIndex) },
  }));
}

export interface FlowProducerChild {
  name: string;
  data: unknown;
  opts?: JobsOptions;
}

/**
 * Classify a failure: retryable codes (provider timeouts, quotas, outages)
 * retry with backoff, permanent codes dead-letter immediately, anything else
 * is treated as retryable per the queue policy.
 */
export function classifyFailure(error: unknown): { retryable: boolean; code: string } {
  if (error instanceof CineflowError) {
    return {
      retryable: isRetryableErrorCode(error.code),
      code: error.code,
    };
  }
  const code = error instanceof Error ? 'UNKNOWN_ERROR' : 'NON_ERROR_REJECTION';
  return { retryable: true, code };
}

/**
 * Move a failed job to the dead-letter queue with its full payload and a
 * stable id, so repeated moves collapse into one entry. The dlq entry is
 * validated before enqueue.
 */
export async function moveToDeadLetter(input: {
  dlq: Queue;
  originalQueueName: string;
  originalJob: Pick<Job, 'id' | 'data'>;
  productionId?: string;
  stage?: string;
  error: unknown;
  failedAt?: Date;
}): Promise<string> {
  const { retryable, code } = classifyFailure(input.error);
  const message = input.error instanceof Error ? input.error.message : String(input.error);
  const originalJobId = input.originalJob.id ?? 'unknown';
  const entry = dlqEntrySchema.parse({
    originalQueue: input.originalQueueName,
    originalJobId,
    productionId: input.productionId,
    stage: input.stage,
    error: { code, message, retryable },
    failedAt: (input.failedAt ?? new Date()).toISOString(),
    payload: input.originalJob.data,
  });
  const id = `dlq:${input.originalQueueName}:${originalJobId}`;
  await input.dlq.add(id, entry, { jobId: id, attempts: 1, removeOnComplete: true });
  return id;
}

/** True when a failure code is permanent and must dead-letter. */
export function shouldDeadLetter(code: string): boolean {
  return isPermanentErrorCode(code as ErrorCode);
}

export function dlqQueueName(): string {
  return DLQ_QUEUE_NAME;
}

export function isPermanentFailure(error: unknown): boolean {
  if (!(error instanceof CineflowError)) return false;
  return isPermanentErrorCode(error.code);
}

export function isRetryableFailure(error: unknown): boolean {
  if (!(error instanceof CineflowError)) return false;
  return isRetryableErrorCode(error.code);
}
