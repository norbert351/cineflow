import type { EnvConfig } from '@cineflow/config';
import { LocalStorageDriver, R2StorageDriver, S3StorageDriver } from '@cineflow/storage';
import { ProviderRegistry } from './registry.js';
import { ClaudeProvider } from './providers/claude.js';
import { ElevenLabsProvider } from './providers/elevenlabs.js';
import { FalProvider } from './providers/fal.js';
import { BytePlusProvider } from './providers/byteplus.js';
import { DeepSeekProvider } from './providers/deepseek.js';
import { FfmpegProvider } from './providers/ffmpeg.js';
import { FirecrawlProvider } from './providers/firecrawl.js';
import { GoogleTtsProvider } from './providers/google-tts.js';
import { HyperframesProvider } from './providers/hyperframes.js';
import { OpenAiTtsProvider } from './providers/openai-tts.js';
import { OpenAIProvider } from './providers/openai.js';
import { PexelsProvider } from './providers/pexels.js';
import { PixabayMusicProvider } from './providers/pixabay-music.js';
import { PixabayProvider } from './providers/pixabay.js';
import { RemotionProvider } from './providers/remotion.js';
import { SearxngProvider } from './providers/searxng.js';
import { StorageProvider } from './providers/storage.js';
import { VoiceboxProvider } from './providers/voicebox.js';
import { UnsplashProvider } from './providers/unsplash.js';
import { FreesoundProvider } from './providers/freesound.js';
import { MemoryNarrationCache } from './narration-cache.js';
import type { ProviderOptions } from './types.js';

/**
 * Wire every provider from environment config. One call builds the whole
 * registry; agents and tools only ever see the registry. Providers whose
 * credentials are absent are skipped so the platform boots without them.
 */
export function buildRegistry(env: EnvConfig, options: ProviderOptions = {}): ProviderRegistry {
  const registry = new ProviderRegistry();

  // LLM providers
  if (env.DEEPSEEK_API_KEY) {
    registry.register(new DeepSeekProvider({
      apiKey: env.DEEPSEEK_API_KEY,
      baseUrl: env.DEEPSEEK_BASE_URL,
      defaultModel: env.DEEPSEEK_MODEL,
      inputCostPerMillionUsd: env.DEEPSEEK_INPUT_COST_PER_MILLION_USD,
      outputCostPerMillionUsd: env.DEEPSEEK_OUTPUT_COST_PER_MILLION_USD,
    }, options));
  }
  if (env.OPENAI_API_KEY) {
    registry.register(new OpenAIProvider({
      apiKey: env.OPENAI_API_KEY,
      baseUrl: env.OPENAI_BASE_URL,
      defaultModel: env.OPENAI_MODEL,
    }, options));
  }
  if (env.ANTHROPIC_API_KEY || env.ANTHROPIC_AUTH_TOKEN) {
    registry.register(new ClaudeProvider({
      apiKey: env.ANTHROPIC_AUTH_TOKEN ?? env.ANTHROPIC_API_KEY!,
      baseUrl: env.ANTHROPIC_BASE_URL,
      defaultModel: env.ANTHROPIC_MODEL,
      // AgentRouter style: the key is a Bearer token, not an x-api-key.
      bearerAuth: Boolean(env.ANTHROPIC_AUTH_TOKEN),
    }, options));
  }
  // Stock media
  if (env.PEXELS_API_KEY) {
    registry.register(new PexelsProvider({ apiKey: env.PEXELS_API_KEY }, options));
  }
  if (env.PIXABAY_API_KEY) {
    registry.register(new PixabayProvider({ apiKey: env.PIXABAY_API_KEY }, options));
    registry.register(new PixabayMusicProvider({ apiKey: env.PIXABAY_API_KEY }, options));
  }
  if (env.UNSPLASH_ACCESS_KEY) {
    registry.register(new UnsplashProvider({ accessKey: env.UNSPLASH_ACCESS_KEY }, options));
  }
  // AI generation
  if (env.FAL_KEY) {
    registry.register(new FalProvider({ apiKey: env.FAL_KEY }, options));
  }
  if (env.BYTEPLUS_API_KEY && env.BYTEPLUS_SEEDREAM_MODEL) {
    registry.register(new BytePlusProvider({
      apiKey: env.BYTEPLUS_API_KEY,
      model: env.BYTEPLUS_SEEDREAM_MODEL,
      baseUrl: env.BYTEPLUS_BASE_URL,
    }, options));
  }
  // Web research (cloud needs a key; self-hosted needs only a base URL)
  if (env.FIRECRAWL_API_KEY || env.FIRECRAWL_BASE_URL) {
    registry.register(
      new FirecrawlProvider(
        {
          apiKey: env.FIRECRAWL_API_KEY,
          baseUrl: env.FIRECRAWL_BASE_URL,
        },
        options,
      ),
    );
  }
  if (env.SEARXNG_BASE_URL) {
    registry.register(new SearxngProvider({ baseUrl: env.SEARXNG_BASE_URL }, options));
  }
  // Voice
  // Voicebox: local-first TTS. Registered whenever a base URL is configured
  // (defaults to http://127.0.0.1:8000) so a healthy local instance is the
  // preferred low-cost option and no paid cloud TTS is required.
  registry.register(new VoiceboxProvider({
    baseUrl: env.VOICEBOX_BASE_URL,
    defaultProfile: env.VOICEBOX_DEFAULT_PROFILE,
    defaultEngine: env.VOICEBOX_DEFAULT_ENGINE,
    defaultModelSize: env.VOICEBOX_DEFAULT_MODEL_SIZE,
    defaultLanguage: env.VOICEBOX_DEFAULT_LANGUAGE,
    cache: new MemoryNarrationCache(),
  }, options));
  if (env.GOOGLE_TTS_API_KEY) {
    registry.register(new GoogleTtsProvider({ apiKey: env.GOOGLE_TTS_API_KEY }, options));
  }
  if (env.OPENAI_API_KEY) {
    registry.register(new OpenAiTtsProvider({ apiKey: env.OPENAI_API_KEY }, options));
  }
  if (env.ELEVENLABS_API_KEY) {
    registry.register(new ElevenLabsProvider({ apiKey: env.ELEVENLABS_API_KEY }, options));
  }
  // Freesound API use is gated because its free API terms are non-commercial.
  // Commercial deployments must explicitly confirm a separate API agreement.
  const freesoundApiAllowed = env.FREESOUND_API_COMMERCIAL_LICENSE_CONFIRMED === 'true'
    || (env.NODE_ENV !== 'production' && env.FREESOUND_API_NONCOMMERCIAL_USE === 'true');
  if (env.FREESOUND_API_KEY && freesoundApiAllowed) {
    registry.register(new FreesoundProvider({ apiKey: env.FREESOUND_API_KEY }, options));
  }
  // Rendering
  registry.register(new FfmpegProvider(undefined, options));
  registry.register(new RemotionProvider('', options));
  registry.register(new HyperframesProvider(undefined, options));
  // Storage
  registry.register(new StorageProvider('local', new LocalStorageDriver(env.LOCAL_STORAGE_DIR), options));
  if (env.R2_ACCOUNT_ID && env.R2_ACCESS_KEY_ID && env.R2_SECRET_ACCESS_KEY && env.R2_BUCKET) {
    registry.register(
      new StorageProvider(
        'r2',
        new R2StorageDriver(env.R2_BUCKET, {
          accountId: env.R2_ACCOUNT_ID,
          accessKeyId: env.R2_ACCESS_KEY_ID,
          secretAccessKey: env.R2_SECRET_ACCESS_KEY,
        }),
        options,
      ),
    );
  }
  if (env.S3_ACCESS_KEY_ID && env.S3_SECRET_ACCESS_KEY && env.S3_BUCKET) {
    registry.register(
      new StorageProvider(
        's3',
        new S3StorageDriver(env.S3_BUCKET, {
          region: env.S3_REGION ?? 'us-east-1',
          credentials: {
            accessKeyId: env.S3_ACCESS_KEY_ID,
            secretAccessKey: env.S3_SECRET_ACCESS_KEY,
          },
        }),
        options,
      ),
    );
  }

  return registry;
}
