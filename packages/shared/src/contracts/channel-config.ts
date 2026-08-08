import { z } from 'zod';
import { publishingPolicySchema } from './publishing-platform.js';

/**
 * ChannelConfig is the only variable between niches. Captured as
 * config_snapshot on every production. See docs/07-json-contracts.md section 2.
 */
export const watermarkSchema = z
  .object({
    enabled: z.boolean(),
    assetRef: z.string().optional(),
    position: z.enum(['bottom-right', 'bottom-left', 'top-right', 'top-left', 'center']).default('bottom-right'),
  })
  .strict();

export const brandSchema = z
  .object({
    name: z.string().min(1),
    colors: z.array(z.string().regex(/^#[0-9a-fA-F]{6}$/)).min(1),
    fonts: z
      .object({
        heading: z.string().min(1),
        body: z.string().min(1),
      })
      .strict(),
    watermark: watermarkSchema,
  })
  .strict();

export const voiceSchema = z
  .object({
    provider: z.enum(['google-tts', 'openai-tts', 'elevenlabs', 'edge-tts']),
    voice: z.string().min(1),
    speed: z.number().min(0.5).max(2).default(1),
    pitch: z.number().min(-20).max(20).default(0),
  })
  .strict();

export const toneSchema = z
  .object({
    style: z.string().min(1),
    pacing: z.string().min(1),
    language: z.string().min(2).default('en'),
  })
  .strict();

export const pacingSchema = z
  .object({
    retentionEventEverySec: z.number().int().positive().default(15),
    maxStaticVisualSec: z.number().int().positive().default(8),
  })
  .strict();

export const visualConfigSchema = z
  .object({
    kenBurns: z
      .object({
        enabled: z.boolean().default(true),
        intensity: z.number().nonnegative().default(0.002),
      })
      .strict(),
    diversity: z
      .object({
        minUniqueAssets: z.number().int().nonnegative().default(20),
        maxUsesPerAsset: z.number().int().positive().default(3),
      })
      .strict(),
  })
  .strict();

export const musicConfigSchema = z
  .object({
    provider: z.enum(['pixabay-music', 'zapsplat', 'artlist', 'epidemic-sound']),
    defaultMood: z.string().min(1),
    duckingDb: z.number().nonnegative().default(6),
  })
  .strict();

export const captionsConfigSchema = z
  .object({
    enabled: z.boolean().default(true),
    style: z.string().min(1).default('bottom-center'),
    maxCharsPerLine: z.number().int().positive().default(42),
  })
  .strict();

export const thumbnailConfigSchema = z
  .object({
    palette: z.enum(['channel', 'custom']).default('channel'),
    textStyle: z.string().min(1).default('bold headline'),
  })
  .strict();

export const qualityGateSchema = z
  .object({
    passThreshold: z.number().min(1).max(10).default(8),
    maxRevisions: z.number().int().nonnegative().default(3),
  })
  .strict();

export const platformConfigSchema = z
  .object({
    targets: z.array(z.enum(['youtube', 'tiktok', 'instagram', 'x', 'facebook', 'podcast'])).min(1),
  })
  .strict();

export const channelConfigSchema = z
  .object({
    schemaVersion: z.string().regex(/^\d+\.\d+\.\d+$/),
    name: z.string().min(1),
    niche: z.string().min(1),
    brand: brandSchema,
    voice: voiceSchema,
    tone: toneSchema,
    pacing: pacingSchema,
    visual: visualConfigSchema,
    music: musicConfigSchema,
    captions: captionsConfigSchema,
    thumbnail: thumbnailConfigSchema,
    qualityGate: qualityGateSchema,
    platform: platformConfigSchema,
    /** Phase 13: publication policy. Optional in the type, defaulted at parse,
     *  so older channel configs stay valid without changes. */
    publishing: publishingPolicySchema.default({
      approval: 'AUTO_PUBLISH',
      defaultVisibility: 'public',
      madeForKids: false,
      license: 'standard',
      allowScheduling: true,
      maxRetries: 2,
    } satisfies z.infer<typeof publishingPolicySchema>).optional(),
  })
  .strict();

export type ChannelConfig = z.infer<typeof channelConfigSchema>;

/** Shared fallback: matches what channelConfigSchema.parse applies. */
export const DEFAULT_PUBLISHING_POLICY: z.infer<typeof publishingPolicySchema> = {
  approval: 'AUTO_PUBLISH',
  defaultVisibility: 'public',
  madeForKids: false,
  license: 'standard',
  allowScheduling: true,
  maxRetries: 2,
};
export type BrandConfig = z.infer<typeof brandSchema>;
