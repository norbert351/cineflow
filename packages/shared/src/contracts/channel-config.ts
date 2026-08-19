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
    provider: z.enum(['google-tts', 'openai-tts', 'elevenlabs', 'edge-tts', 'voicebox']),
    voice: z.string().min(1),
    speed: z.number().min(0.5).max(2).default(1),
    pitch: z.number().min(-20).max(20).default(0),
  })
  .strict();

/**
 * Channel voice profile: the editorial identity of the narrator. Pure
 * configuration — the voice character, delivery mode, energy, emotion,
 * pace, authority, warmth, drama, pause behavior, and what to avoid. The
 * TTS layer must respect it (voice-profile compatibility checking) and the
 * script writer must write narration that fits it. Values are descriptive
 * strings so any niche can express its own voice without new code.
 */
export const voiceProfileSchema = z
  .object({
    voiceCharacter: z.string().min(1).default('deep, mature, calm, authoritative, cinematic'),
    delivery: z.string().min(1).default('measured documentary narration'),
    energy: z.string().min(1).default('low-to-medium'),
    emotion: z.string().min(1).default('controlled curiosity'),
    pace: z.string().min(1).default('deliberate'),
    authority: z.string().min(1).default('high'),
    warmth: z.string().min(1).default('moderate'),
    drama: z.string().min(1).default('subtle'),
    pauseStyle: z.string().min(1).default('natural strategic pauses'),
    avoid: z.array(z.string()).default(['cheerful commercial voice', 'exaggerated enthusiasm', 'robotic cadence', 'childish tone', 'overly dramatic trailer voice']),
  })
  .strict();

export type ChannelVoiceProfile = z.infer<typeof voiceProfileSchema>;

/**
 * Editorial style profile: the channel's editing identity, separate from
 * topic. A new channel provides a different configuration without touching
 * CineFlow's core editing engine. Every field is descriptive; the editing
 * director and QA use them as the editorial contract.
 */
export const editorialStyleSchema = z
  .object({
    visualLanguage: z.string().min(1).default('cinematic documentary'),
    pacingStyle: z.string().min(1).default('measured, narration-driven'),
    cutStyle: z.string().min(1).default('hard cuts on story beats'),
    transitionStyle: z.string().min(1).default('subtle, purposeful'),
    motionStyle: z.string().min(1).default('slow, purposeful camera moves'),
    captionStyle: z.string().min(1).default('bottom-center, keyword emphasis'),
    musicStyle: z.string().min(1).default('dark ambient bed, ducked under narration'),
    sfxStyle: z.string().min(1).default('minimal, reason-driven'),
    colorStyle: z.string().min(1).default('deep blues, high contrast'),
    narrationStyle: z.string().min(1).default('rhythmic documentary narration with intentional pauses'),
    voiceProfile: z.string().min(1).default('documentary-narrator'),
    openingStyle: z.string().min(1).default('cold open on the hook, first visual supports first line'),
    endingStyle: z.string().min(1).default('earned resolve, brief hold'),
    visualDensity: z.number().min(0).max(1).default(0.7),
    assetReuseLimit: z.number().int().positive().default(1),
    preferredVisualTypes: z.array(z.string()).default(['stock-video', 'stock-photo', 'diagram', 'infographic', 'map', 'generated-image', 'typography']),
  })
  .strict();

export type EditorialStyle = z.infer<typeof editorialStyleSchema>;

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
    /** Phase 16 editorial correction: the channel's narrator identity. */
    voiceProfile: voiceProfileSchema.optional(),
    /** Phase 16 editorial correction: the channel's editing identity, separate from topic. */
    editorialStyle: editorialStyleSchema.optional(),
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
