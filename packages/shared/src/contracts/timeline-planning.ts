import { z } from 'zod';
import { assetSelectionOutputSchema } from './asset-selection.js';
import { channelConfigSchema } from './channel-config.js';
import { scenePlanningOutputSchema } from './scene-planning.js';
import { visualDirectionOutputSchema } from './visual-direction.js';

export const timelinePlanningInputSchema = z
  .object({
    channel: channelConfigSchema,
    scenePlan: scenePlanningOutputSchema,
    visualDirection: visualDirectionOutputSchema,
    assetSelection: assetSelectionOutputSchema,
  })
  .strict();

export const motionDirectiveSchema = z
  .object({
    type: z.enum(['tilt', 'push', 'pan', 'ken-burns', 'parallax', 'static']),
    from: z.string().optional(),
    to: z.string().optional(),
    target: z.string().optional(),
    zoom: z.number().positive().optional(),
    ease: z.enum(['linear', 'easeIn', 'easeOut', 'easeInOut']).default('easeInOut'),
  })
  .strict();

export const transitionSchema = z
  .object({
    type: z.enum(['cut', 'fade', 'cross-dissolve', 'wipe', 'dip-to-black']),
    durationMs: z.number().int().nonnegative().default(0),
    from: z.string().optional(),
  })
  .strict();

export const timelineItemSchema = z
  .object({
    id: z.string().min(1),
    sceneId: z.string().min(1),
    kind: z.enum(['video', 'image', 'audio', 'music', 'sfx', 'voiceover', 'caption', 'graphic', 'transition']),
    layer: z.number().int().nonnegative().default(0),
    startMs: z.number().int().nonnegative(),
    durationMs: z.number().int().positive(),
    assetId: z.string().min(1),
    motion: motionDirectiveSchema.optional(),
    transitionIn: transitionSchema.optional(),
    transitionOut: transitionSchema.optional(),
    camera: z.string().optional(),
  })
  .strict();

export const retentionEventSchema = z
  .object({
    atMs: z.number().int().nonnegative(),
    type: z.string().min(1),
  })
  .strict();

export const timelinePlanningOutputSchema = z
  .object({
    schemaVersion: z.string().regex(/^\d+\.\d+\.\d+$/),
    fps: z.number().int().positive().default(30),
    resolution: z
      .object({
        width: z.number().int().positive(),
        height: z.number().int().positive(),
      })
      .strict(),
    items: z.array(timelineItemSchema).min(1),
    retentionEvents: z.array(retentionEventSchema).default([]),
    durationSec: z.number().positive(),
  })
  .strict();

export type TimelinePlanningInput = z.infer<typeof timelinePlanningInputSchema>;
export type TimelinePlanningOutput = z.infer<typeof timelinePlanningOutputSchema>;
export type TimelineItem = z.infer<typeof timelineItemSchema>;
