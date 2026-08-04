import { z } from 'zod';
import { channelConfigSchema } from './channel-config.js';
import { scriptOutputSchema } from './script.js';
import { visualDirectionOutputSchema } from './visual-direction.js';

export const thumbnailInputSchema = z
  .object({
    channel: channelConfigSchema,
    script: scriptOutputSchema,
    visualDirection: visualDirectionOutputSchema,
  })
  .strict();

export const thumbnailOutputSchema = z
  .object({
    schemaVersion: z.string().regex(/^\d+\.\d+\.\d+$/),
    concept: z.string().min(1),
    headline: z.string().min(1),
    subtext: z.string().optional(),
    composition: z.string().min(1),
    palette: z.array(z.string().regex(/^#[0-9a-fA-F]{6}$/)).min(1),
    assetRefs: z.array(z.string()).default([]),
    aiImageBrief: z.string().optional(),
    titleText: z.string().min(1),
    style: z.string().min(1).default('channel'),
  })
  .strict();

export type ThumbnailInput = z.infer<typeof thumbnailInputSchema>;
export type ThumbnailOutput = z.infer<typeof thumbnailOutputSchema>;
