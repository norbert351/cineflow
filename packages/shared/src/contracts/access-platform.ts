import { z } from 'zod';

/**
 * Access-layer contracts (Agent + Web). LLM provider configuration,
 * artifact records and delivery, agent keys and scopes, production status
 * views and video results. OpenAI, Anthropic and DeepSeek are supported LLM providers.
 */

// ------------------------------------------------------------------ LLM

export const llmProviderIdSchema = z.enum(['OPENAI', 'ANTHROPIC', 'DEEPSEEK']);

export const llmProviderConfigSchema = z.object({
  schemaVersion: z.literal('1.0.0'),
  provider: llmProviderIdSchema,
  model: z.string().min(1).max(128),
  temperature: z.number().min(0).max(2).optional(),
  maxTokens: z.number().int().positive().optional(),
  timeoutMs: z.number().int().positive().default(60_000),
  retry: z.object({ attempts: z.number().int().min(1).max(10).default(3), backoffMs: z.number().int().positive().default(500) }).default({ attempts: 3, backoffMs: 500 }),
});
export type LlmProviderConfig = z.infer<typeof llmProviderConfigSchema>;
export type LlmProviderId = z.infer<typeof llmProviderIdSchema>;

export const llmRequestSchema = z.object({
  system: z.string().max(20_000).optional(),
  messages: z.array(z.object({ role: z.enum(['system', 'user', 'assistant']), content: z.string().max(60_000) })).min(1),
  temperature: z.number().min(0).max(2).optional(),
  maxTokens: z.number().int().positive().optional(),
});
export type LlmRequest = z.infer<typeof llmRequestSchema>;

export const llmResponseSchema = z.object({
  text: z.string(),
  usage: z.object({ promptTokens: z.number().int().nonnegative(), completionTokens: z.number().int().nonnegative() }).optional(),
  provider: llmProviderIdSchema,
  model: z.string(),
});
export type LlmResponse = z.infer<typeof llmResponseSchema>;

// -------------------------------------------------------------- artifacts

export const artifactTypeSchema = z.enum(['VIDEO', 'THUMBNAIL', 'CAPTIONS', 'SUBTITLES', 'AUDIO', 'PROJECT', 'QUALITY_REPORT']);

export const artifactRecordSchema = z.object({
  schemaVersion: z.literal('1.0.0'),
  artifactId: z.string().min(1),
  organizationId: z.string().min(1),
  productionId: z.string().min(1),
  channelId: z.string().min(1),
  type: artifactTypeSchema,
  mimeType: z.string(),
  sizeBytes: z.number().int().nonnegative(),
  createdAt: z.string().datetime(),
  /** Signed download URL with expiry; never a filesystem path. */
  downloadUrl: z.string().url().optional(),
  expiresAt: z.string().datetime().optional(),
  /** Set once the artifact bytes passed deterministic validation. */
  validated: z.boolean().default(false),
  /** SHA-256 of the stored bytes; the downloaded bytes must match it. */
  sha256: z.string().optional(),
  /** Deterministic validation result (checks, duration, resolution, codecs). */
  validation: z.record(z.string(), z.unknown()).optional(),
});
export type ArtifactRecord = z.infer<typeof artifactRecordSchema>;
export type ArtifactType = z.infer<typeof artifactTypeSchema>;

export const videoResultSchema = z.object({
  schemaVersion: z.literal('1.0.0'),
  productionId: z.string(),
  videoUrl: z.string().url(),
  downloadRef: z.string(),
  durationSeconds: z.number().int().nonnegative().optional(),
  resolution: z.string().optional(),
  format: z.string().optional(),
  qualityScore: z.number().min(0).max(100).optional(),
  qualityReport: z.record(z.string(), z.unknown()).optional(),
  thumbnailUrl: z.string().url().optional(),
  captionsUrl: z.string().url().optional(),
  summary: z.string().optional(),
  /** Validated VIDEO artifact identity (production validation fix). */
  artifactId: z.string().optional(),
  sha256: z.string().optional(),
  validationChecks: z.array(z.record(z.string(), z.unknown())).optional(),
});
export type VideoResult = z.infer<typeof videoResultSchema>;

// ------------------------------------------------------------- agent auth

export const agentScopeSchema = z.enum([
  'production:create',
  'production:read',
  'production:control',
  'artifact:read',
  'quality:read',
  'channel:read',
  'research:read',
  'studio:read',
  'studio:write',
  'generation:image',
  'generation:video',
  'generation:read',
  'generation:cancel',
  'audio:search',
  'audio:import',
]);

export const agentKeySchema = z.object({
  schemaVersion: z.literal('1.0.0'),
  keyId: z.string().min(1),
  organizationId: z.string().min(1),
  label: z.string().min(1),
  /** SHA-256 hash of the raw key; the raw key is returned exactly once. */
  keyHash: z.string(),
  scopes: z.array(agentScopeSchema).min(1),
  status: z.enum(['ACTIVE', 'REVOKED']).default('ACTIVE'),
  createdAt: z.string().datetime(),
  expiresAt: z.string().datetime().optional(),
});
export type AgentKey = z.infer<typeof agentKeySchema>;
export type AgentScope = z.infer<typeof agentScopeSchema>;

// ------------------------------------------------- production status view

export const productionStageStatusSchema = z.enum(['PENDING', 'RUNNING', 'COMPLETE', 'FAILED', 'SKIPPED']);

export const agentProductionStatusSchema = z.object({
  schemaVersion: z.literal('1.0.0'),
  productionId: z.string(),
  organizationId: z.string(),
  channelId: z.string(),
  overallStatus: z.string(),
  currentStage: z.string(),
  progress: z.number().min(0).max(1),
  error: z.string().optional(),
  qualityStatus: z.string(),
  artifactStatus: z.string(),
  revisionCount: z.number().int().nonnegative(),
  estimatedCompletionAt: z.string().datetime().optional(),
  stages: z.array(z.object({ stage: z.string(), status: productionStageStatusSchema })),
});
export type AgentProductionStatus = z.infer<typeof agentProductionStatusSchema>;

// -------------------------------------------------------------- web input

export const createVideoRequestSchema = z.object({
  topic: z.string().min(1).max(500),
  instructions: z.string().max(4000).optional(),
  duration: z.number().int().min(15).max(3600).optional(),
  language: z.string().max(32).optional(),
  voice: z.string().max(64).optional(),
  style: z.string().max(128).optional(),
  llmProvider: llmProviderIdSchema,
  references: z.array(z.string().max(2000)).max(20).optional(),
});
export type CreateVideoRequest = z.infer<typeof createVideoRequestSchema>;

// ------------------------------------------------------------------- api

export const agentApiErrorSchema = z.object({
  code: z.string(),
  message: z.string(),
  requestId: z.string(),
  retryable: z.boolean(),
});
export type AgentApiError = z.infer<typeof agentApiErrorSchema>;
