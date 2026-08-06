import { z } from 'zod';
import { channelConfigSchema } from './channel-config.js';
import { creativeDirectionOutputSchema } from './creative-direction.js';
import { researchReportSchema } from './research-platform.js';
import { scenePlanningOutputSchema } from './scene-planning.js';
import { scriptOutputSchema } from './script.js';
import { CAMERA_LANGUAGES, SCENE_TRANSITIONS } from './scene-platform.js';
import { VISUAL_STYLES, visualMemorySchema, visualReasoningSchema } from './visual-platform.js';

/**
 * Visual planning stage. Input is the channel config, the rich Phase 4
 * ResearchReport, the Phase 5 ScriptReport, the Phase 6 CreativeBlueprint,
 * and the Phase 7 ScenePlan. Output is the complete VisualDirection: every
 * scene gets a validated visual strategy covering objectives, motion,
 * authenticity, realism, opportunities, coverage, camera intent, visual
 * style, queries, and graphics. The visual director decides WHAT should be
 * shown, never WHICH assets satisfy it. That decision belongs to the asset
 * collection stage.
 */
export const visualPlanningInputSchema = z
  .object({
    channel: channelConfigSchema,
    research: researchReportSchema,
    script: scriptOutputSchema,
    creativeDirection: creativeDirectionOutputSchema,
    scenePlan: scenePlanningOutputSchema,
  })
  .strict();

export const visualDirectiveSchema = z
  .object({
    sceneId: z.string().min(1),
    narrationRef: z.string().min(1),
    emotion: z.string().min(1),
    camera: z.enum(CAMERA_LANGUAGES),
    cameraIntent: z.string().min(1),
    visualStyle: z.enum(VISUAL_STYLES),
    durationSec: z.number().positive(),
    transition: z.enum(SCENE_TRANSITIONS),
    assetQueries: z.array(z.string().min(3)).min(1),
    music: z.string().min(1),
    ambient: z.array(z.string()).default([]),
    reasoning: visualReasoningSchema,
    motionNotes: z.string().min(1),
    graphicOpportunities: z.array(z.string()).default([]),
  })
  .strict();

export const visualDirectionOutputSchema = z
  .object({
    schemaVersion: z.string().regex(/^\d+\.\d+\.\d+$/),
    scriptId: z.string().min(1),
    directives: z.array(visualDirectiveSchema).min(1),
    visualMemory: visualMemorySchema,
  })
  .strict();

export type VisualPlanningInput = z.infer<typeof visualPlanningInputSchema>;
export type VisualDirectionOutput = z.infer<typeof visualDirectionOutputSchema>;
export type VisualDirective = z.infer<typeof visualDirectiveSchema>;
