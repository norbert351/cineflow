/**
 * Queue definitions. Every queue in the platform is declared here once with
 * its full metadata: name, contracts, retry policy, concurrency hint, timeout,
 * priority and worker assignment. The registry validates the set at module
 * load, so a bad definition fails at boot, never at runtime.
 */

import { PIPELINE_STAGES, type PipelineStage } from '@cineflow/shared';
import { z } from 'zod';
import {
  STAGE_INPUT_CONTRACTS,
  STAGE_OUTPUT_CONTRACTS,
  isKnownContract,
} from './contracts.js';
import {
  EXECUTOR_RETRY_POLICY,
  AGENT_RETRY_POLICY,
  WEBHOOK_RETRY_POLICY,
  INFRA_RETRY_POLICY,
  retryPolicySchema,
} from './retry.js';
import { LLM_AGENT_STAGES } from '@cineflow/shared';

/** Worker groups from docs/08-queue-architecture.md section 10. */
export const WORKER_GROUPS = ['agent-workers', 'render-workers', 'prep-workers', 'webhook-workers'] as const;

export type WorkerGroup = (typeof WORKER_GROUPS)[number];

export const QueueKind = {
  STAGE: 'stage',
  INFRA: 'infra',
} as const;

export type QueueKind = (typeof QueueKind)[keyof typeof QueueKind];

export const queueDefinitionSchema = z
  .object({
    name: z.string().min(1),
    version: z.string().regex(/^\d+\.\d+\.\d+$/, 'queue version must be semver'),
    kind: z.enum([QueueKind.STAGE, QueueKind.INFRA]),
    description: z.string().min(1),
    inputContract: z.string().min(1),
    outputContract: z.string().min(1),
    retry: retryPolicySchema,
    concurrency: z.number().int().min(1).max(64),
    timeoutSeconds: z.number().int().positive(),
    priority: z.number().int().min(0).max(2_097_151),
    worker: z.enum(WORKER_GROUPS),
  })
  .strict();

export type QueueDefinition = z.infer<typeof queueDefinitionSchema>;

export function isAgentStage(stage: PipelineStage): boolean {
  return (LLM_AGENT_STAGES as readonly PipelineStage[]).includes(stage);
}

/**
 * One queue per pipeline stage plus the four infrastructure queues. The full
 * metadata surface every queue must expose: name, input contract, output
 * contract, retry policy, concurrency hint, timeout, priority, worker.
 */
export const QUEUE_DEFINITIONS: readonly QueueDefinition[] = [
  ...PIPELINE_STAGES.map<QueueDefinition>((stage) => {
    const agent = isAgentStage(stage);
    const retry = agent ? AGENT_RETRY_POLICY : EXECUTOR_RETRY_POLICY;
    const worker: WorkerGroup =
      stage === 'render' || stage === 'export'
        ? 'render-workers'
        : agent
          ? 'agent-workers'
          : 'render-workers';
    return {
      name: `q.${stage}`,
      version: '1.0.0',
      kind: QueueKind.STAGE,
      description: `stage queue for ${stage}`,
      inputContract: STAGE_INPUT_CONTRACTS[stage],
      outputContract: STAGE_OUTPUT_CONTRACTS[stage],
      retry,
      concurrency: stage === 'render' || stage === 'export' ? 2 : agent ? 4 : 3,
      timeoutSeconds: stage === 'render' ? 3600 : stage === 'export' ? 1800 : 600,
      priority: 0,
      worker,
    };
  }),
  {
    name: 'q.asset-prep',
    version: '1.0.0',
    kind: QueueKind.INFRA,
    description: 'download, transcode and cache media assets to R2',
    inputContract: 'asset-prep.v1',
    outputContract: 'asset-prep-output.v1',
    retry: INFRA_RETRY_POLICY,
    concurrency: 8,
    timeoutSeconds: 900,
    priority: 0,
    worker: 'prep-workers',
  },
  {
    name: 'q.media-cache',
    version: '1.0.0',
    kind: QueueKind.INFRA,
    description: 'media dedup registry maintenance',
    inputContract: 'media-cache.v1',
    outputContract: 'media-cache-output.v1',
    retry: INFRA_RETRY_POLICY,
    concurrency: 8,
    timeoutSeconds: 300,
    priority: 0,
    worker: 'prep-workers',
  },
  {
    name: 'q.dlq',
    version: '1.0.0',
    kind: QueueKind.INFRA,
    description: 'dead letters for every queue, surfaced in the UI',
    inputContract: 'dlq-entry.v1',
    outputContract: 'dlq-resolved.v1',
    retry: { maxAttempts: 1, backoff: 'none', baseDelayMs: 0, jitter: false, repairRetry: false },
    concurrency: 4,
    timeoutSeconds: 120,
    priority: 0,
    worker: 'prep-workers',
  },
  {
    name: 'q.webhooks',
    version: '1.0.0',
    kind: QueueKind.INFRA,
    description: 'outbound webhook deliveries',
    inputContract: 'webhook-delivery.v1',
    outputContract: 'webhook-delivery-result.v1',
    retry: WEBHOOK_RETRY_POLICY,
    concurrency: 4,
    timeoutSeconds: 120,
    priority: 0,
    worker: 'webhook-workers',
  },
];

export function assertQueueContractNames(definitions: readonly QueueDefinition[]): void {
  for (const def of definitions) {
    if (!isKnownContract(def.inputContract)) {
      throw new Error(`queue ${def.name} declares unknown input contract ${def.inputContract}`);
    }
    if (!isKnownContract(def.outputContract)) {
      throw new Error(`queue ${def.name} declares unknown output contract ${def.outputContract}`);
    }
  }
}
