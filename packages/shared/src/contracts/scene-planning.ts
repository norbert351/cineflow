import { z } from 'zod';
import { channelConfigSchema } from './channel-config.js';
import { creativeDirectionOutputSchema } from './creative-direction.js';
import { scriptOutputSchema } from './script.js';

export const scenePlanningInputSchema = z
  .object({
    channel: channelConfigSchema,
    script: scriptOutputSchema,
    creativeDirection: creativeDirectionOutputSchema,
  })
  .strict();

export const sceneSchema = z
  .object({
    id: z.string().min(1),
    narrationRef: z.string().min(1),
    title: z.string().min(1),
    emotion: z.string().min(1),
    visualObjective: z.string().min(1),
    queries: z.array(z.string().min(3)).min(1),
    visualType: z.enum(['stock_video', 'stock_image', 'ai_image', 'map', 'diagram', 'motion_graphics', 'archive']),
    estimatedDurationSec: z.number().positive(),
    ambience: z.string().optional(),
    transitionNotes: z.string().optional(),
  })
  .strict();

export const scenePlanningOutputSchema = z
  .object({
    schemaVersion: z.string().regex(/^\d+\.\d+\.\d+$/),
    scenes: z.array(sceneSchema).min(1),
  })
  .strict();

export type ScenePlanningInput = z.infer<typeof scenePlanningInputSchema>;
export type ScenePlanningOutput = z.infer<typeof scenePlanningOutputSchema>;
export type Scene = z.infer<typeof sceneSchema>;
