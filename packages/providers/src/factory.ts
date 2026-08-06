import type { EnvConfig } from '@cineflow/config';
import { LocalStorageDriver, R2StorageDriver, S3StorageDriver } from '@cineflow/storage';
import { ProviderRegistry } from './registry.js';
import { AgentRouterProvider } from './providers/agentrouter.js';
import { ClaudeProvider } from './providers/claude.js';
import { ElevenLabsProvider } from './providers/elevenlabs.js';
import { FalProvider } from './providers/fal.js';
import { FfmpegProvider } from './providers/ffmpeg.js';
import { FirecrawlProvider } from './providers/firecrawl.js';
import { GeminiProvider } from './providers/gemini.js';
import { GoogleTtsProvider } from './providers/google-tts.js';
import { HyperframesProvider } from './providers/hyperframes.js';
import { OpenAiTtsProvider } from './providers/openai-tts.js';
import { OpenAIProvider } from './providers/openai.js';
import { OpenRouterProvider } from './providers/openrouter.js';
import { PexelsProvider } from './providers/pexels.js';
import { PixabayMusicProvider } from './providers/pixabay-music.js';
import { PixabayProvider } from './providers/pixabay.js';
import { RemotionProvider } from './providers/remotion.js';
import { SearxngProvider } from './providers/searxng.js';
import { StorageProvider } from './providers/storage.js';
import { UnsplashProvider } from './providers/unsplash.js';
import { ZapSplatProvider } from './providers/zapsplat.js';
import type { ProviderOptions } from './types.js';

/**
 * Wire every provider from environment config. One call builds the whole
 * registry; agents and tools only ever see the registry. Providers whose
 * credentials are absent are skipped so the platform boots without them.
 */
export function buildRegistry(env: EnvConfig, options: ProviderOptions = {}): ProviderRegistry {
  const registry = new ProviderRegistry();

  // LLM
  if (env.GEMINI_API_KEY) {
    registry.register(new GeminiProvider({ apiKey: env.GEMINI_API_KEY }, options));
  }
  if (env.OPENAI_API_KEY) {
    registry.register(new OpenAIProvider({ apiKey: env.OPENAI_API_KEY }, options));
  }
  if (env.ANTHROPIC_API_KEY) {
    registry.register(new ClaudeProvider({ apiKey: env.ANTHROPIC_API_KEY }, options));
  }
  if (env.OPENROUTER_API_KEY) {
    registry.register(new OpenRouterProvider({ apiKey: env.OPENROUTER_API_KEY }, options));
  }
  // AgentRouter: OpenAI-compatible gateway (agentrouter.org), one key for
  // Claude, GPT, DeepSeek and more. Same protocol as Codex and Claude Code.
  if (env.AGENTROUTER_API_KEY) {
    registry.register(
      new AgentRouterProvider(
        {
          apiKey: env.AGENTROUTER_API_KEY,
          baseUrl: env.AGENTROUTER_BASE_URL,
          defaultModel: env.AGENTROUTER_DEFAULT_MODEL,
        },
        options,
      ),
    );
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
  if (env.GOOGLE_TTS_API_KEY) {
    registry.register(new GoogleTtsProvider({ apiKey: env.GOOGLE_TTS_API_KEY }, options));
  }
  if (env.OPENAI_API_KEY) {
    registry.register(new OpenAiTtsProvider({ apiKey: env.OPENAI_API_KEY }, options));
  }
  if (env.ELEVENLABS_API_KEY) {
    registry.register(new ElevenLabsProvider({ apiKey: env.ELEVENLABS_API_KEY }, options));
  }
  // Sound effects
  if (env.ZAPSPLAT_API_KEY) {
    registry.register(new ZapSplatProvider({ apiKey: env.ZAPSPLAT_API_KEY }, options));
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
