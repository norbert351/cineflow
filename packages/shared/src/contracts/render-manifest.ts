import { z } from 'zod';
import { assetSelectionOutputSchema } from './asset-selection.js';
import { audioPlanningOutputSchema } from './audio-planning.js';
import { channelConfigSchema } from './channel-config.js';
import { motionGraphicsOutputSchema } from './motion-graphics.js';
import { timelinePlanningOutputSchema } from './timeline-planning.js';

export const editingInputSchema = z
  .object({
    channel: channelConfigSchema,
    timeline: timelinePlanningOutputSchema,
    audio: audioPlanningOutputSchema,
    motionGraphics: motionGraphicsOutputSchema,
    assetSelection: assetSelectionOutputSchema,
  })
  .strict();

export const manifestSceneSchema = z
  .object({
    id: z.string().min(1),
    durationMs: z.number().int().positive(),
    transitionIn: z.string().min(1),
    transitionOut: z.string().min(1),
  })
  .strict();

export const manifestAssetSchema = z
  .object({
    id: z.string().min(1),
    kind: z.string().min(1),
    objectKey: z.string().min(1),
    durationMs: z.number().int().nonnegative().optional(),
  })
  .strict();

export const audioTrackSchema = z
  .object({
    kind: z.enum(['voiceover', 'music', 'sfx']),
    assetRef: z.string().min(1),
    startMs: z.number().int().nonnegative(),
    volume: z.number().min(0).max(1).default(1),
    duck: z
      .object({
        trigger: z.enum(['voiceover', 'music', 'sfx']),
        reductionDb: z.number().nonnegative(),
      })
      .strict()
      .optional(),
  })
  .strict();

export const captionTrackSchema = z
  .object({
    startMs: z.number().int().nonnegative(),
    endMs: z.number().int().positive(),
    text: z.string().min(1),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.endMs <= value.startMs) {
      ctx.addIssue({ code: 'custom', message: 'endMs must be greater than startMs', path: ['endMs'] });
    }
  });

export const manifestOutputSchema = z
  .object({
    width: z.number().int().positive(),
    height: z.number().int().positive(),
    fps: z.number().positive(),
    codec: z.string().min(1).default('h264'),
    crf: z.number().int().min(0).max(51).default(20),
    audioCodec: z.string().min(1).default('aac'),
    audioBitrateKbps: z.number().int().positive().default(192),
  })
  .strict();

export const renderManifestSchema = z
  .object({
    schemaVersion: z.string().regex(/^\d+\.\d+\.\d+$/),
    template: z.string().min(1),
    output: manifestOutputSchema,
    scenes: z.array(manifestSceneSchema).min(1),
    timeline: z.array(z.unknown()),
    assets: z.array(manifestAssetSchema).min(1),
    audioTracks: z.array(audioTrackSchema).default([]),
    captions: z.array(captionTrackSchema).default([]),
    graphics: z.array(z.unknown()).default([]),
    branding: z
      .object({
        watermark: z.string().min(1),
        position: z.string().min(1).default('bottom-right'),
      })
      .strict()
      .optional(),
  })
  .strict();

export type EditingInput = z.infer<typeof editingInputSchema>;
export type RenderManifest = z.infer<typeof renderManifestSchema>;
