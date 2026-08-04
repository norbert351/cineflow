import { z } from 'zod';
import { AGENTS, PIPELINE_STAGES } from './constants.js';

/**
 * The envelope every payload travels in. Nothing moves between agents, the
 * orchestrator, or the API without it. See docs/07-json-contracts.md section 1.
 */
export const envelopeSchema = z
  .object({
    schemaVersion: z.string().regex(/^\d+\.\d+\.\d+$/, 'schemaVersion must be semver'),
    contract: z.string().min(1),
    runId: z.string().min(1),
    productionId: z.string().min(1),
    stage: z.enum(PIPELINE_STAGES),
    agent: z.enum(AGENTS),
    revision: z.number().int().nonnegative().default(0),
    createdAt: z.string().datetime({ offset: true }),
  })
  .strict();

export type Envelope = z.infer<typeof envelopeSchema>;

export function createEnvelope(input: {
  contract: string;
  runId: string;
  productionId: string;
  stage: Envelope['stage'];
  agent: Envelope['agent'];
  revision?: number;
  createdAt?: string;
}): Envelope {
  return envelopeSchema.parse({
    schemaVersion: '1.0.0',
    contract: input.contract,
    runId: input.runId,
    productionId: input.productionId,
    stage: input.stage,
    agent: input.agent,
    revision: input.revision ?? 0,
    createdAt: input.createdAt ?? new Date().toISOString(),
  });
}
