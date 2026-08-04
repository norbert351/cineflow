import { z } from 'zod';
import { channelConfigSchema } from './channel-config.js';
import { creativeDirectionOutputSchema } from './creative-direction.js';
import { scenePlanningOutputSchema } from './scene-planning.js';

export const visualPlanningInputSchema = z
  .object({
    channel: channelConfigSchema,
    scenePlan: scenePlanningOutputSchema,
    creativeDirection: creativeDirectionOutputSchema,
  })
  .strict();

export const visualDirectiveSchema = z
  .object({
    sceneId: z.string().min(1),
    emotion: z.string().min(1),
    camera: z.string().min(1),
    duration: z.number().positive(),
    transition: z.string().min(1),
    assetQueries: z.array(z.string().min(3)).min(1),
    music: z.string().min(1),
    ambient: z.array(z.string()).default([]),
  })
  .strict();

export const visualMemorySchema = z
  .object({
    assetUses: z.record(z.string(), z.number().int().nonnegative()).default({}),
    maxUsesPerAsset: z.number().int().positive().default(3),
  })
  .strict();

export const visualDirectionOutputSchema = z
  .object({
    schemaVersion: z.string().regex(/^\d+\.\d+\.\d+$/),
    directives: z.array(visualDirectiveSchema).min(1),
    visualMemory: visualMemorySchema,
  })
  .strict();

export type VisualPlanningInput = z.infer<typeof visualPlanningInputSchema>;
export type VisualDirectionOutput = z.infer<typeof visualDirectionOutputSchema>;
export type VisualDirective = z.infer<typeof visualDirectiveSchema>;
