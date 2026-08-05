/**
 * Queue names. This module is the single source of truth for every queue name
 * in the platform. Nothing else may invent a queue name: stage queues derive
 * from the canonical pipeline stages in @cineflow/shared, infrastructure
 * queues are declared here once, and the registry rejects anything else.
 *
 * Naming invariant from the architecture baseline: stage names, queue names,
 * database stage values and contract names stay in lockstep.
 */

import { PIPELINE_STAGES, type PipelineStage } from '@cineflow/shared';

/** Infrastructure queues that are not stages. */
export const INFRA_QUEUE_SUFFIXES = ['asset-prep', 'media-cache', 'dlq', 'webhooks'] as const;

export type InfraQueueSuffix = (typeof INFRA_QUEUE_SUFFIXES)[number];

/** Every queue name in the platform, derived in one place. */
export const QUEUE_NAMES = [
  ...PIPELINE_STAGES.map((stage) => `q.${stage}`),
  ...INFRA_QUEUE_SUFFIXES.map((suffix) => `q.${suffix}`),
] as const;

export type QueueName = (typeof QUEUE_NAMES)[number];

/** The dead-letter queue. */
export const DLQ_QUEUE_NAME: QueueName = 'q.dlq';

export function isQueueName(value: string): value is QueueName {
  return (QUEUE_NAMES as readonly string[]).includes(value);
}

export function isInfraQueue(name: string): boolean {
  return INFRA_QUEUE_SUFFIXES.some((suffix) => name === `q.${suffix}`);
}

/** Queue name for a pipeline stage, e.g. visual-planning -> q.visual-planning. */
export function queueForStage(stage: PipelineStage): QueueName {
  return `q.${stage}`;
}

/** Inverse of queueForStage. Returns undefined for infra queues. */
export function stageForQueue(name: QueueName): PipelineStage | undefined {
  for (const stage of PIPELINE_STAGES) {
    if (name === `q.${stage}`) return stage;
  }
  return undefined;
}

/** True when the queue backs a pipeline stage rather than infrastructure. */
export function isStageQueue(name: string): boolean {
  return isQueueName(name) && stageForQueue(name) !== undefined;
}

export function assertQueueName(value: string): QueueName {
  if (!isQueueName(value)) {
    throw new Error(`unknown queue name: ${value}`);
  }
  return value;
}
