import { z } from 'zod';
import { channelConfigSchema } from './channel-config.js';
import { seoOutputSchema } from './seo.js';
import { thumbnailOutputSchema } from './thumbnail.js';

export const publishInputSchema = z
  .object({
    channel: channelConfigSchema,
    seo: seoOutputSchema,
    thumbnail: thumbnailOutputSchema,
    renderRef: z.string().min(1),
  })
  .strict();

export const publishResultSchema = z
  .object({
    externalId: z.string().min(1),
    externalUrl: z.string().url(),
    status: z.enum(['published', 'scheduled', 'uploaded']),
  })
  .strict();

export const publishOutputSchema = z
  .object({
    schemaVersion: z.string().regex(/^\d+\.\d+\.\d+$/),
    platform: z.enum(['youtube', 'tiktok', 'instagram', 'x', 'facebook', 'podcast']),
    videoRef: z.string().min(1),
    title: z.string().min(1),
    description: z.string().min(1),
    tags: z.array(z.string()).default([]),
    thumbnailRef: z.string().optional(),
    visibility: z.enum(['public', 'unlisted', 'private']).default('public'),
    scheduleFor: z.string().datetime({ offset: true }).optional(),
    playlistIds: z.array(z.string()).default([]),
    publishResult: publishResultSchema,
  })
  .strict();

export type PublishInput = z.infer<typeof publishInputSchema>;
export type PublishOutput = z.infer<typeof publishOutputSchema>;
