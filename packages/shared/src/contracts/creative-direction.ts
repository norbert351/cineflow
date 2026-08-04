import { z } from 'zod';
import { channelConfigSchema } from './channel-config.js';
import { scriptOutputSchema } from './script.js';

export const creativeDirectionInputSchema = z
  .object({
    channel: channelConfigSchema,
    script: scriptOutputSchema,
  })
  .strict();

export const constraintSchema = z
  .object({
    priority: z.enum(['P1', 'P2', 'P3', 'P4', 'P5', 'P6']),
    rule: z.string().min(1),
  })
  .strict();

export const creativeDirectionOutputSchema = z
  .object({
    schemaVersion: z.string().regex(/^\d+\.\d+\.\d+$/),
    targetAudience: z
      .object({
        age: z.string().min(1),
        interest: z.string().min(1),
      })
      .strict(),
    emotionalArc: z.array(z.string().min(1)).min(1),
    pacingProfile: z.string().min(1),
    visualStyle: z.string().min(1),
    musicDirection: z.string().min(1),
    referencePoints: z.array(z.string()).default([]),
    constraints: z.array(constraintSchema).min(1),
  })
  .strict();

export type CreativeDirectionInput = z.infer<typeof creativeDirectionInputSchema>;
export type CreativeDirectionOutput = z.infer<typeof creativeDirectionOutputSchema>;
export type Constraint = z.infer<typeof constraintSchema>;
