import { z } from 'zod';

/**
 * Canonical provider ids for CINEFLOW. Single source of truth, kebab-case.
 * Docs/02-technical-architecture.md section 4 lists the same inventory.
 * Adding a provider means adding its id here, implementing the matching
 * interface in packages/providers, and registering it. No agent changes.
 */
export const PROVIDER_IDS = [
  // LLM providers
  'openai',
  'deepseek',
  'claude',
  // stock media
  'pexels',
  'pixabay',
  'unsplash',
  // AI generation
  'fal',
  'byteplus',
  // web research
  'firecrawl',
  'searxng',
  // voice
  'voicebox',
  'google-tts',
  'openai-tts',
  'elevenlabs',
  // music and sound effects
  'pixabay-music',
  'freesound',
  // rendering
  'remotion',
  'ffmpeg',
  'hyperframes',
  // storage
  'r2',
  's3',
  'local',
] as const;

export type ProviderId = (typeof PROVIDER_IDS)[number];

export function isProviderId(value: string): value is ProviderId {
  return (PROVIDER_IDS as readonly string[]).includes(value);
}

/** What a provider can do. A single provider may carry several capabilities. */
export const PROVIDER_CAPABILITIES = [
  'llm',
  'stock-video',
  'stock-image',
  'image-generation',
  'video-generation',
  'web-research',
  'tts',
  'music',
  'sfx',
  'render',
  'storage',
] as const;

export type ProviderCapability = (typeof PROVIDER_CAPABILITIES)[number];

export const providerIdSchema = z.enum(PROVIDER_IDS);
export const providerCapabilitySchema = z.enum(PROVIDER_CAPABILITIES);

/**
 * Canonical tool ids. Tools are the only surface agents touch. Each tool is
 * provider-agnostic and may fan out across several providers internally.
 */
export const TOOL_IDS = [
  'search-stock-video',
  'search-images',
  'generate-voice',
  'generate-thumbnail',
  'generate-image',
  'search-music',
  'search-sound-effects',
  'search-web',
  'scrape-web',
  'download-asset',
  'upload-asset',
  'rank-assets',
  'extract-metadata',
  'render-timeline',
  'compress-video',
] as const;

export type ToolId = (typeof TOOL_IDS)[number];

export function isToolId(value: string): value is ToolId {
  return (TOOL_IDS as readonly string[]).includes(value);
}

export const toolIdSchema = z.enum(TOOL_IDS);

/** What kind of media a MediaItem carries. */
export const mediaKindSchema = z.enum(['video', 'image', 'music', 'sfx', 'voiceover', 'graphic']);
export type MediaKind = z.infer<typeof mediaKindSchema>;

/**
 * The standard response contract. Every provider normalizes to this shape
 * before anything else in the platform sees the result. Provider-specific
 * response objects never escape the provider layer.
 */
export const mediaItemSchema = z
  .object({
    provider: providerIdSchema,
    providerItemId: z.string().min(1),
    kind: mediaKindSchema,
    url: z.string().url(),
    downloadUrl: z.string().url().optional(),
    thumbnailUrl: z.string().url().optional(),
    license: z.enum(['free', 'standard', 'enhanced']),
    author: z.string().min(1).optional(),
    width: z.number().int().positive().optional(),
    height: z.number().int().positive().optional(),
    durationMs: z.number().int().nonnegative().optional(),
    mimeType: z.string().min(1).optional(),
    tags: z.array(z.string()).default([]),
    score: z.number().min(0).max(10),
    hash: z.string().min(1).optional(),
    sourceUrl: z.string().url().optional(),
    licenseUrl: z.string().url().optional(),
    licenseName: z.string().min(1).optional(),
    attributionRequired: z.boolean().optional(),
  })
  .strict();

export type MediaItem = z.infer<typeof mediaItemSchema>;

/**
 * Normalized provider failure. Providers never throw raw SDK or HTTP errors.
 * code is a stable string per failure class (timeout, rate_limited, auth,
 * not_found, server, quota, content_policy, invalid_response, network).
 */
export const providerFailureSchema = z
  .object({
    provider: providerIdSchema,
    code: z.string().min(1),
    message: z.string().min(1),
    retryable: z.boolean(),
    suggestedAction: z.string().min(1),
  })
  .strict();

export type ProviderFailure = z.infer<typeof providerFailureSchema>;

/**
 * Quality profile attached to every downloaded asset. Becomes the searchable
 * record for later phases (visual memory, continuity, dedup).
 */
export const qualityProfileSchema = z
  .object({
    provider: providerIdSchema,
    license: z.enum(['free', 'standard', 'enhanced']),
    hash: z.string().min(1),
    width: z.number().int().positive().optional(),
    height: z.number().int().positive().optional(),
    aspectRatio: z.number().positive().optional(),
    orientation: z.enum(['landscape', 'portrait', 'square']).optional(),
    resolution: z.number().int().nonnegative().optional(),
    sharpness: z.number().min(0).max(1).optional(),
    compression: z.number().min(0).max(1).optional(),
    noise: z.number().min(0).max(1).optional(),
    popularity: z.number().min(0).max(1).optional(),
    historicalAccuracy: z.number().min(0).max(1).optional(),
    visualRelevance: z.number().min(0).max(1).optional(),
    overallScore: z.number().min(0).max(10).default(0),
  })
  .strict();

export type QualityProfile = z.infer<typeof qualityProfileSchema>;

/**
 * Normalized web research result. Firecrawl (and future web providers)
 * return this shape so the research agent never sees provider-specific
 * response objects.
 */
export const webSourceSchema = z
  .object({
    provider: providerIdSchema,
    url: z.string().url(),
    title: z.string().min(1),
    markdown: z.string().min(1),
    author: z.string().min(1).optional(),
    publishedAt: z.string().min(1).optional(),
    siteName: z.string().min(1).optional(),
  })
  .strict();

export type WebSource = z.infer<typeof webSourceSchema>;
