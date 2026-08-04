import { z } from 'zod';
import { channelConfigSchema } from './channel-config.js';

/**
 * Research stage. Input is the user brief, output is the verified evidence
 * base. See docs/07-json-contracts.md sections 3 and the agent spec.
 */
export const researchInputSchema = z
  .object({
    channel: channelConfigSchema,
    brief: z.string().min(1),
    topicHints: z.array(z.string()).max(10).default([]),
    maxFacts: z.number().int().positive().max(100).default(40),
  })
  .strict();

export const sourceRefSchema = z
  .object({
    source: z.string().min(1),
    url: z.string().url(),
    accessedAt: z.string().datetime({ offset: true }),
    type: z.enum(['peer-reviewed', 'government', 'news', 'primary', 'book', 'documentary', 'other']),
  })
  .strict();

export const keyFactSchema = z
  .object({
    claim: z.string().min(1),
    confidence: z.enum(['high', 'medium', 'low']),
    sourceRefs: z.array(sourceRefSchema).min(1),
  })
  .strict();

export const controversySchema = z
  .object({
    topic: z.string().min(1),
    positions: z.array(z.string()).min(2),
    note: z.string().optional(),
  })
  .strict();

export const topicOptionSchema = z
  .object({
    title: z.string().min(1),
    hook: z.string().min(1),
    curiosity: z.number().int().min(1).max(10),
    uniqueness: z.number().int().min(1).max(10),
    visualPotential: z.number().int().min(1).max(10),
    rationale: z.string().min(1),
  })
  .strict();

export const researchOutputSchema = z
  .object({
    schemaVersion: z.string().regex(/^\d+\.\d+\.\d+$/),
    summary: z.string().min(1),
    narrativeArc: z.array(z.string().min(1)).min(1),
    keyFacts: z.array(keyFactSchema).min(1),
    controversies: z.array(controversySchema).default([]),
    topicOptions: z.array(topicOptionSchema).min(3),
  })
  .strict();

export type ResearchInput = z.infer<typeof researchInputSchema>;
export type ResearchOutput = z.infer<typeof researchOutputSchema>;
export type SourceRef = z.infer<typeof sourceRefSchema>;
export type KeyFact = z.infer<typeof keyFactSchema>;
