import { describe, expect, it } from 'vitest';
import { buildRegistry } from './factory.js';

const FULL_ENV = {
  NODE_ENV: 'test',
  DATABASE_URL: 'postgres://localhost:5432/cineflow',
  OPENAI_API_KEY: 'o-key',
  DEEPSEEK_API_KEY: 'ds-key',
  DEEPSEEK_MODEL: 'deepseek-chat',
  BYTEPLUS_API_KEY: 'bp-key',
  BYTEPLUS_SEEDREAM_MODEL: 'seedream-endpoint-id',
  ANTHROPIC_API_KEY: 'a-key',
  PEXELS_API_KEY: 'p-key',
  PIXABAY_API_KEY: 'pi-key',
  UNSPLASH_ACCESS_KEY: 'u-key',
  FAL_KEY: 'f-key',
  FIRECRAWL_API_KEY: 'fc-key',
  SEARXNG_BASE_URL: 'http://localhost:8080',
  ELEVENLABS_API_KEY: 'e-key',
  GOOGLE_TTS_API_KEY: 'gt-key',
  FREESOUND_API_KEY: 'fs-key',
  FREESOUND_API_NONCOMMERCIAL_USE: 'true',
  R2_ACCOUNT_ID: 'acct',
  R2_ACCESS_KEY_ID: 'r2-id',
  R2_SECRET_ACCESS_KEY: 'r2-secret',
  R2_BUCKET: 'r2-bucket',
  S3_ACCESS_KEY_ID: 's3-id',
  S3_SECRET_ACCESS_KEY: 's3-secret',
  S3_BUCKET: 's3-bucket',
} as const;

describe('buildRegistry', () => {
  it('registers every provider whose credentials are present', () => {
    const registry = buildRegistry(FULL_ENV as never);
    const ids = registry.ids();
    for (const expected of [
      'openai',
      'deepseek',
      'claude',
      'pexels',
      'pixabay',
      'pixabay-music',
      'unsplash',
      'fal',
      'byteplus',
      'firecrawl',
      'searxng',
      'google-tts',
      'openai-tts',
      'elevenlabs',
      'freesound',
      'ffmpeg',
      'remotion',
      'hyperframes',
      'local',
      'r2',
      's3',
    ]) {
      expect(ids).toContain(expected);
    }
  });

  it('skips providers without credentials', () => {
    const registry = buildRegistry({ NODE_ENV: 'test', DATABASE_URL: 'x' } as never);
    expect(registry.has('openai')).toBe(false);
    expect(registry.has('deepseek')).toBe(false);
    expect(registry.has('byteplus')).toBe(false);
    expect(registry.has('freesound')).toBe(false);
    expect(registry.has('pexels')).toBe(false);
    expect(registry.has('local')).toBe(true);
    expect(registry.has('ffmpeg')).toBe(true);
  });

  it('does not enable Freesound API in production without commercial API approval', () => {
    const registry = buildRegistry({ NODE_ENV: 'production', DATABASE_URL: 'x', FREESOUND_API_KEY: 'fs-key', FREESOUND_API_NONCOMMERCIAL_USE: 'true' } as never);
    expect(registry.has('freesound')).toBe(false);
  });

  it('enables Freesound in production only after commercial API approval', () => {
    const registry = buildRegistry({
      NODE_ENV: 'production',
      DATABASE_URL: 'x',
      FREESOUND_API_KEY: 'fs-key',
      FREESOUND_API_COMMERCIAL_LICENSE_CONFIRMED: 'true',
    } as never);
    expect(registry.has('freesound')).toBe(true);
  });

  it('exposes render and storage capabilities', () => {
    const registry = buildRegistry(FULL_ENV as never);
    const render = registry.byCapability('render');
    expect(render.map((p) => p.id)).toEqual(expect.arrayContaining(['ffmpeg', 'remotion']));
    const storage = registry.byCapability('storage');
    expect(storage.map((p) => p.id)).toEqual(expect.arrayContaining(['local', 'r2', 's3']));
    const tts = registry.byCapability('tts');
    expect(tts.map((p) => p.id)).not.toContain('openai');
    expect(tts.map((p) => p.id)).toEqual(expect.arrayContaining(['openai-tts', 'elevenlabs', 'google-tts']));
  });
});
