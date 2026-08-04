import { z } from 'zod';
import { channelConfigSchema } from './channel-config.js';
import { scriptOutputSchema } from './script.js';
import { timelinePlanningOutputSchema } from './timeline-planning.js';

export const motionGraphicsInputSchema = z
  .object({
    channel: channelConfigSchema,
    script: scriptOutputSchema,
    timeline: timelinePlanningOutputSchema,
  })
  .strict();

export const graphicKindSchema = z.enum([
  'title',
  'lower-third',
  'caption',
  'chart',
  'map-overlay',
  'end-screen',
  'callout',
]);

export const graphicConfigSchema = z
  .object({
    text: z.string().min(1),
    font: z.string().min(1),
    color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
    position: z.enum(['center', 'bottom-left', 'bottom-right', 'top-left', 'top-right', 'bottom-center']),
    animation: z.string().min(1).default('fade'),
  })
  .strict();

export const graphicSchema = z
  .object({
    id: z.string().min(1),
    sceneId: z.string().min(1),
    kind: graphicKindSchema,
    startMs: z.number().int().nonnegative(),
    durationMs: z.number().int().positive(),
    config: graphicConfigSchema,
  })
  .strict();

export const captionStyleSchema = z
  .object({
    enabled: z.boolean().default(true),
    style: z.string().min(1).default('bottom-center'),
    font: z.string().min(1).default('Inter'),
    maxCharsPerLine: z.number().int().positive().default(42),
  })
  .strict();

export const motionGraphicsOutputSchema = z
  .object({
    schemaVersion: z.string().regex(/^\d+\.\d+\.\d+$/),
    captions: captionStyleSchema,
    graphics: z.array(graphicSchema).default([]),
    watermark: z
      .object({
        assetRef: z.string().min(1),
        position: z.string().min(1).default('bottom-right'),
        opacity: z.number().min(0).max(1).default(0.6),
      })
      .strict(),
  })
  .strict();

export type MotionGraphicsInput = z.infer<typeof motionGraphicsInputSchema>;
export type MotionGraphicsOutput = z.infer<typeof motionGraphicsOutputSchema>;
