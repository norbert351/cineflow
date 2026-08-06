import { z } from 'zod';
import { channelConfigSchema } from './channel-config.js';
import { creativeBlueprintSchema } from './creative-platform.js';
import { scenePlanSchema } from './scene-platform.js';
import { scriptOutputSchema } from './script.js';

/**
 * Scene planning stage. Input is the channel config, the rich Phase 5
 * ScriptReport, and the Phase 6 CreativeBlueprint. Output is the complete
 * ScenePlan, which becomes the only source of truth for every downstream
 * visual system. The scene planner designs visual storytelling structure
 * only, never media, editing, or rendering.
 */
export const scenePlanningInputSchema = z
  .object({
    channel: channelConfigSchema,
    script: scriptOutputSchema,
    creativeDirection: creativeBlueprintSchema,
  })
  .strict();

/** Scene planning output contract. The rich ScenePlan is the single output shape. */
export const scenePlanningOutputSchema = scenePlanSchema;

export type ScenePlanningInput = z.infer<typeof scenePlanningInputSchema>;
export type ScenePlanningOutput = z.infer<typeof scenePlanningOutputSchema>;
