import { z } from 'zod';
import { channelConfigSchema } from './channel-config.js';
import { creativeDirectionOutputSchema } from './creative-direction.js';
import { researchReportSchema } from './research-platform.js';
import { scenePlanningOutputSchema } from './scene-planning.js';
import { scriptOutputSchema } from './script.js';
import { visualDirectionOutputSchema } from './visual-direction.js';
import { visualPlanSchema } from './visual-platform.js';

/**
 * Asset collection stage. Input is the channel config, the research and
 * script reports, the CreativeBlueprint, the ScenePlan, and the validated
 * VisualDirection. Output is the complete VisualPlan, the only source of
 * truth for every downstream package: per scene it carries the selected
 * assets, alternatives, ten-axis scores, license metadata, generation
 * decisions, camera intent, visual style, motion notes, duration,
 * transitions, graphic opportunities, and fallbacks. The asset selector
 * decides WHICH assets satisfy each scene and WHEN AI generation is
 * preferable, never how the video is edited or rendered.
 */
export const assetCollectionInputSchema = z
  .object({
    channel: channelConfigSchema,
    research: researchReportSchema,
    script: scriptOutputSchema,
    creativeDirection: creativeDirectionOutputSchema,
    scenePlan: scenePlanningOutputSchema,
    visualDirection: visualDirectionOutputSchema,
  })
  .strict();

/** Asset collection output contract. The rich VisualPlan is the single output shape. */
export const assetSelectionOutputSchema = visualPlanSchema;

export type AssetCollectionInput = z.infer<typeof assetCollectionInputSchema>;
export type AssetSelectionOutput = z.infer<typeof assetSelectionOutputSchema>;
