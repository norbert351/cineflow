import { z } from 'zod';
import { channelConfigSchema } from './channel-config.js';
import { researchOutputSchema } from './research.js';

/**
 * Script stage. Input is the research output, output is the narration script
 * with retention structure and claim traceability.
 */
export const scriptInputSchema = z
  .object({
    channel: channelConfigSchema,
    research: researchOutputSchema,
    brief: z.string().min(1),
  })
  .strict();

export const hookSchema = z
  .object({
    question: z.string().min(1),
    promise: z.string().min(1),
  })
  .strict();

export const scriptSectionSchema = z
  .object({
    id: z.string().min(1),
    purpose: z.enum(['hook', 'context', 'deep-dive', 'modern-connection', 'close']),
    narration: z.string().min(1),
    claimRefs: z.array(z.string()).default([]),
    retentionEvents: z.array(z.string()).default([]),
    estimatedDurationSec: z.number().int().positive(),
  })
  .strict();

export const scriptOutputSchema = z
  .object({
    schemaVersion: z.string().regex(/^\d+\.\d+\.\d+$/),
    title: z.string().min(1),
    wordCount: z.number().int().positive(),
    hook: hookSchema,
    sections: z.array(scriptSectionSchema).min(1),
  })
  .strict();

export type ScriptInput = z.infer<typeof scriptInputSchema>;
export type ScriptOutput = z.infer<typeof scriptOutputSchema>;
export type ScriptSection = z.infer<typeof scriptSectionSchema>;
