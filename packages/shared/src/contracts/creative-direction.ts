import { z } from 'zod';
import { channelConfigSchema } from './channel-config.js';
import { creativeBlueprintSchema } from './creative-platform.js';
import { scriptOutputSchema } from './script.js';

/**
 * Creative direction stage. Input is the channel config and the rich Phase 5
 * ScriptReport. Output is the Phase 6 CreativeBlueprint: the creative source
 * of truth for every later phase.
 */
export const creativeDirectionInputSchema = z
  .object({
    channel: channelConfigSchema,
    script: scriptOutputSchema,
  })
  .strict();

/** Creative direction output contract. The rich CreativeBlueprint is the single output shape. */
export const creativeDirectionOutputSchema = creativeBlueprintSchema;

export type CreativeDirectionInput = z.infer<typeof creativeDirectionInputSchema>;
export type CreativeDirectionOutput = z.infer<typeof creativeDirectionOutputSchema>;
