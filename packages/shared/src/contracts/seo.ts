import { z } from 'zod';
import { channelConfigSchema } from './channel-config.js';
import { researchOutputSchema } from './research.js';
import { scenePlanningOutputSchema } from './scene-planning.js';
import { scriptOutputSchema } from './script.js';

export const seoInputSchema = z
  .object({
    channel: channelConfigSchema,
    script: scriptOutputSchema,
    scenePlan: scenePlanningOutputSchema,
    research: researchOutputSchema,
  })
  .strict();

export const chapterSchema = z
  .object({
    title: z.string().min(1),
    startSec: z.number().int().nonnegative(),
  })
  .strict();

export const endScreenSchema = z
  .object({
    type: z.enum(['subscribe', 'next-video', 'playlist', 'none']).default('none'),
    videoRef: z.string().optional(),
  })
  .strict();

export const seoOutputSchema = z
  .object({
    schemaVersion: z.string().regex(/^\d+\.\d+\.\d+$/),
    title: z.string().min(1).max(100),
    description: z.string().min(1).max(5000),
    tags: z.array(z.string().min(1)).max(60).default([]),
    chapters: z.array(chapterSchema).default([]),
    category: z.string().min(1),
    keywords: z.array(z.string().min(1)).default([]),
    hashtags: z.array(z.string().min(1)).default([]),
    endScreen: endScreenSchema,
  })
  .strict();

export type SeoInput = z.infer<typeof seoInputSchema>;
export type SeoOutput = z.infer<typeof seoOutputSchema>;
