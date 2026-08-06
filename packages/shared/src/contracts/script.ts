import { z } from 'zod';
import { channelConfigSchema } from './channel-config.js';
import { researchReportSchema } from './research-platform.js';
import { scriptReportSchema } from './script-platform.js';

/**
 * Script stage. Input is the Phase 4 ResearchReport plus channel config,
 * output is the full script report with story beats, hooks, chapters,
 * narration, citations, and review metadata. The script agent never does
 * independent research: every statement traces back to the ResearchReport.
 */
export const scriptInputSchema = z
  .object({
    channel: channelConfigSchema,
    research: researchReportSchema,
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

/** Script output contract. Phase 5 rich report is the single output shape. */
export const scriptOutputSchema = scriptReportSchema;

export type ScriptInput = z.infer<typeof scriptInputSchema>;
export type ScriptOutput = z.infer<typeof scriptOutputSchema>;
export type ScriptSection = z.infer<typeof scriptSectionSchema>;
