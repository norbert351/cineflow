import { CineflowError, ErrorCode } from '@cineflow/shared';
import { z } from 'zod';

/**
 * Environment contract. Malformed or unknown env fails fast at boot.
 * See docs/03-folder-structure.md section 5.
 */
const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().positive().default(3000),
    DATABASE_URL: z.string().min(1),
    REDIS_URL: z.string().min(1).default('redis://localhost:6379'),
    JWT_SECRET: z.string().default('dev-only-secret-change-me-please-32chars-minimum'),
    R2_ACCOUNT_ID: z.string().optional(),
    R2_ACCESS_KEY_ID: z.string().optional(),
    R2_SECRET_ACCESS_KEY: z.string().optional(),
    R2_BUCKET: z.string().optional(),
    R2_ENDPOINT: z.string().url().optional(),
    S3_ACCESS_KEY_ID: z.string().optional(),
    S3_SECRET_ACCESS_KEY: z.string().optional(),
    S3_REGION: z.string().optional(),
    S3_BUCKET: z.string().optional(),
    LOCAL_STORAGE_DIR: z.string().min(1).default('.local-storage'),
    CINEFLOW_CONFIG_DIR: z.string().min(1).default('configs'),
    OPENAI_API_KEY: z.string().optional(),
    OPENAI_BASE_URL: z.string().url().optional(),
    OPENAI_MODEL: z.string().optional(),
    DEEPSEEK_API_KEY: z.string().optional(),
    DEEPSEEK_BASE_URL: z.string().url().optional(),
    DEEPSEEK_MODEL: z.string().optional(),
    DEEPSEEK_INPUT_COST_PER_MILLION_USD: z.coerce.number().nonnegative().optional(),
    DEEPSEEK_OUTPUT_COST_PER_MILLION_USD: z.coerce.number().nonnegative().optional(),
    ANTHROPIC_API_KEY: z.string().optional(),
    /** AgentRouter (anthropic-compatible) style: key sent as a Bearer token. */
    ANTHROPIC_AUTH_TOKEN: z.string().optional(),
    /** Anthropic-compatible base URL WITHOUT /v1 (e.g. https://agentrouter.org). */
    ANTHROPIC_BASE_URL: z.string().url().optional(),
    ANTHROPIC_MODEL: z.string().optional(),
    PEXELS_API_KEY: z.string().optional(),
    PIXABAY_API_KEY: z.string().optional(),
    UNSPLASH_ACCESS_KEY: z.string().optional(),
    FAL_KEY: z.string().optional(),
    FAL_VIDEO_MODEL: z.enum(['minimax/h3-max-turbo/image-to-video']).optional(),
    FAL_TEXT_VIDEO_MODEL: z.enum(['minimax/h3-max-turbo/text-to-video']).optional(),
    BYTEPLUS_API_KEY: z.string().optional(),
    BYTEPLUS_BASE_URL: z.string().url().optional(),
    BYTEPLUS_SEEDREAM_MODEL: z.string().optional(),
    BYTEPLUS_SEEDREAM_ESTIMATED_COST_USD: z.coerce.number().nonnegative().optional(),
    CINEFLOW_MCP_TOKEN: z.string().optional(),
    CINEFLOW_MCP_ORGANIZATION_ID: z.string().optional(),
    CINEFLOW_MCP_USER_ID: z.string().optional(),

    FIRECRAWL_API_KEY: z.string().optional(),
    FIRECRAWL_BASE_URL: z.string().url().optional(),
    SEARXNG_BASE_URL: z.string().url().optional(),
    VOICEBOX_BASE_URL: z.string().url().optional(),
    VOICEBOX_DEFAULT_PROFILE: z.string().optional(),
    VOICEBOX_DEFAULT_ENGINE: z.string().optional(),
    VOICEBOX_DEFAULT_MODEL_SIZE: z.string().optional(),
    VOICEBOX_DEFAULT_LANGUAGE: z.string().optional(),
    ELEVENLABS_API_KEY: z.string().optional(),
    GOOGLE_TTS_API_KEY: z.string().optional(),
    FREESOUND_API_KEY: z.string().optional(),
    FREESOUND_API_COMMERCIAL_LICENSE_CONFIRMED: z.enum(['true', 'false']).default('false'),
    FREESOUND_API_NONCOMMERCIAL_USE: z.enum(['true', 'false']).default('false'),
    CINEFLOW_SFX_DIR: z.string().min(1).default('assets/sfx'),
  })
  .passthrough()
  .superRefine((value, ctx) => {
    if (value.NODE_ENV === 'production') {
      const defaultSecret = 'dev-only-secret-change-me-please-32chars-minimum';
      if (value.JWT_SECRET === defaultSecret || value.JWT_SECRET.length < 32) {
        ctx.addIssue({
          code: 'custom',
          message: 'JWT_SECRET must be a strong, non-default secret in production',
          path: ['JWT_SECRET'],
        });
      }
    }
  });

export type EnvConfig = z.infer<typeof envSchema>;

let cached: EnvConfig | undefined;

/** Parse a raw environment object. Pure, testable. */
export function parseEnv(input: Record<string, unknown>): EnvConfig {
  const result = envSchema.safeParse(input);
  if (!result.success) {
    throw new CineflowError(ErrorCode.CONFIG_INVALID, 'environment validation failed', {
      issues: result.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
    });
  }
  return result.data;
}

/** Load from process.env once, fail fast on first boot. */
export function loadEnv(): EnvConfig {
  if (!cached) {
    cached = parseEnv(process.env as Record<string, unknown>);
  }
  return cached;
}

export function resetEnvCache(): void {
  cached = undefined;
}
