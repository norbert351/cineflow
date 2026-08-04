import { z } from 'zod';
import { channelConfigSchema } from './channel-config.js';
import { scenePlanningOutputSchema } from './scene-planning.js';
import { visualDirectionOutputSchema } from './visual-direction.js';

export const assetCollectionInputSchema = z
  .object({
    channel: channelConfigSchema,
    scenePlan: scenePlanningOutputSchema,
    visualDirection: visualDirectionOutputSchema,
  })
  .strict();

export const assetKindSchema = z.enum([
  'stock_video',
  'stock_image',
  'ai_image',
  'music',
  'sfx',
  'voiceover',
  'graphic',
  'thumbnail',
]);

export const assetSelectionSchema = z
  .object({
    sceneId: z.string().min(1),
    kind: assetKindSchema,
    provider: z.string().min(1),
    assetId: z.string().min(1),
    url: z.string().url(),
    thumbnailUrl: z.string().url().optional(),
    width: z.number().int().positive().optional(),
    height: z.number().int().positive().optional(),
    durationMs: z.number().int().nonnegative().optional(),
    license: z.enum(['free', 'standard', 'enhanced']),
    costUsd: z.number().nonnegative().default(0),
    score: z.number().min(0).max(10),
    query: z.string().min(1),
    rationale: z.string().min(1),
  })
  .strict();

export const rejectedAssetSchema = z
  .object({
    query: z.string().min(1),
    reason: z.string().min(1),
  })
  .strict();

export const assetSelectionOutputSchema = z
  .object({
    schemaVersion: z.string().regex(/^\d+\.\d+\.\d+$/),
    selections: z.array(assetSelectionSchema).min(1),
    rejected: z.array(rejectedAssetSchema).default([]),
    costEstimateUsd: z.number().nonnegative().default(0),
  })
  .strict();

export type AssetCollectionInput = z.infer<typeof assetCollectionInputSchema>;
export type AssetSelectionOutput = z.infer<typeof assetSelectionOutputSchema>;
export type AssetSelection = z.infer<typeof assetSelectionSchema>;
export type AssetKind = z.infer<typeof assetKindSchema>;
