/**
 * Typed job payloads. Every job in the platform carries one of these shapes
 * and nothing else: stage jobs for pipeline work, infra jobs for the support
 * queues, and dlq entries for dead letters. Payloads are validated against
 * their contract at enqueue time, so a job can never carry an unvalidated
 * payload into a worker.
 */

import { createEnvelope, getContractSchema, isPipelineStage, type Envelope } from '@cineflow/shared';
import { z } from 'zod';
import { isKnownContract, STAGE_AGENTS } from './contracts.js';
import { assertQueue, QUEUE_REGISTRY } from './registry.js';

export const jobBudgetSchema = z
  .object({
    maxTokens: z.number().int().positive(),
    maxCostUsd: z.number().nonnegative(),
  })
  .strict();

export type JobBudget = z.infer<typeof jobBudgetSchema>;

/**
 * Envelope as carried on a job. Identical shape to the shared envelope, but
 * stage and agent are open strings so custom workflows (whose stages are not
 * in the canonical pipeline) can ride the same transport. Pipeline stages
 * still produce shared envelopes with enum-validated stage and agent.
 */
export const jobEnvelopeSchema = z
  .object({
    schemaVersion: z.string().regex(/^\d+\.\d+\.\d+$/, 'schemaVersion must be semver'),
    contract: z.string().min(1),
    runId: z.string().min(1),
    productionId: z.string().min(1),
    stage: z.string().min(1),
    agent: z.string().min(1),
    revision: z.number().int().nonnegative().default(0),
    createdAt: z.string().datetime({ offset: true }),
  })
  .strict();

export type JobEnvelope = z.infer<typeof jobEnvelopeSchema>;

/**
 * Stage job data. The payload field is validated against the queue's input
 * contract by buildStageJobData before the job is ever added, so workers only
 * ever see contract-valid payloads.
 */
export const stageJobDataSchema = z
  .object({
    productionId: z.string().min(1),
    stage: z.string().min(1),
    runIndex: z.number().int().nonnegative(),
    revision: z.number().int().nonnegative(),
    input: z
      .object({
        envelope: jobEnvelopeSchema,
        payload: z.unknown(),
      })
      .strict(),
    budget: jobBudgetSchema,
    parentJobId: z.string().optional(),
    childJobIds: z.array(z.string()).optional(),
  })
  .strict();

export type StageJobData = z.infer<typeof stageJobDataSchema>;

export const dlqEntrySchema = z
  .object({
    originalQueue: z.string().min(1),
    originalJobId: z.string().min(1),
    productionId: z.string().optional(),
    stage: z.string().optional(),
    error: z
      .object({
        code: z.string().min(1),
        message: z.string().min(1),
        retryable: z.boolean(),
      })
      .strict(),
    failedAt: z.string().datetime({ offset: true }),
    payload: z.unknown(),
  })
  .strict();

export type DlqEntryData = z.infer<typeof dlqEntrySchema>;

export const webhookDeliverySchema = z
  .object({
    deliveryId: z.string().min(1),
    eventType: z.string().min(1),
    url: z.string().url(),
    headers: z.record(z.string(), z.string()).default({}),
    body: z.unknown(),
    attempt: z.number().int().nonnegative().default(0),
  })
  .strict();

export type WebhookDeliveryData = z.infer<typeof webhookDeliverySchema>;

export const assetPrepJobSchema = z
  .object({
    assetId: z.string().min(1),
    sourceUrl: z.string().url(),
    targetBucket: z.string().min(1),
    targetKey: z.string().min(1),
    transcode: z
      .object({
        format: z.string().min(1),
        width: z.number().int().positive().optional(),
        height: z.number().int().positive().optional(),
      })
      .strict()
      .optional(),
  })
  .strict();

export type AssetPrepJobData = z.infer<typeof assetPrepJobSchema>;

/** Deterministic job id, collapses duplicate enqueues (docs/08 section 3). */
export function jobIdFor(productionId: string, stage: string, runIndex: number): string {
  return `prod:${productionId}:${stage}:${runIndex}`;
}

/** Deterministic dlq entry id, so re-moves of the same job collapse. */
export function dlqEntryIdFor(originalQueue: string, originalJobId: string): string {
  return `dlq:${originalQueue}:${originalJobId}`;
}

/**
 * Validate a payload against a stage's input contract. Registered contracts
 * are validated strictly, declared-but-unregistered contracts pass through
 * (their schemas ship with the phase that owns them), unknown contracts throw.
 */
export function validateStageInput(stage: string, payload: unknown): unknown {
  const def = QUEUE_REGISTRY.forStage(stage);
  if (!def) {
    throw new Error(`no queue registered for stage: ${stage}`);
  }
  const contract = def.inputContract;
  if (!isKnownContract(contract)) {
    throw new Error(`stage ${stage} maps to unknown input contract ${contract}`);
  }
  const schema = getContractSchema(contract);
  if (schema) {
    const result = schema.safeParse(payload);
    if (!result.success) {
      throw new Error(`stage ${stage} input failed contract ${contract} validation`);
    }
    return result.data;
  }
  return payload;
}

/**
 * Build validated stage job data. This is the only constructor for stage
 * jobs: it resolves the queue definition, validates the payload against the
 * input contract, and stamps the envelope. Never build stage job data by
 * hand.
 */
export function buildStageJobData(input: {
  productionId: string;
  stage: string;
  runIndex: number;
  revision?: number;
  payload: unknown;
  budget: JobBudget;
  envelope?: JobEnvelope;
  parentJobId?: string;
  childJobIds?: string[];
}): StageJobData {
  assertQueue(`q.${input.stage}`);
  const validated = validateStageInput(input.stage, input.payload);
  let envelope: JobEnvelope;
  if (input.envelope) {
    envelope = input.envelope;
  } else if (isPipelineStage(input.stage)) {
    envelope = createEnvelope({
      contract: QUEUE_REGISTRY.forStage(input.stage)?.inputContract ?? input.stage,
      runId: jobIdFor(input.productionId, input.stage, input.runIndex),
      productionId: input.productionId,
      stage: input.stage,
      agent: STAGE_AGENTS[input.stage] as Envelope['agent'],
      revision: input.revision ?? 0,
    });
  } else {
    envelope = jobEnvelopeSchema.parse({
      schemaVersion: '1.0.0',
      contract: QUEUE_REGISTRY.forStage(input.stage)?.inputContract ?? input.stage,
      runId: jobIdFor(input.productionId, input.stage, input.runIndex),
      productionId: input.productionId,
      stage: input.stage,
      agent: input.stage,
      revision: input.revision ?? 0,
      createdAt: new Date().toISOString(),
    });
  }
  return stageJobDataSchema.parse({
    productionId: input.productionId,
    stage: input.stage,
    runIndex: input.runIndex,
    revision: input.revision ?? 0,
    input: { envelope, payload: validated },
    budget: input.budget,
    parentJobId: input.parentJobId,
    childJobIds: input.childJobIds,
  });
}

/** Validate job data against its schema. Throws on malformed payloads. */
export function assertStageJobData(data: unknown): StageJobData {
  return stageJobDataSchema.parse(data);
}

export function assertDlqEntry(data: unknown): DlqEntryData {
  return dlqEntrySchema.parse(data);
}

export function assertWebhookDelivery(data: unknown): WebhookDeliveryData {
  return webhookDeliverySchema.parse(data);
}

export function assertAssetPrepJob(data: unknown): AssetPrepJobData {
  return assetPrepJobSchema.parse(data);
}
