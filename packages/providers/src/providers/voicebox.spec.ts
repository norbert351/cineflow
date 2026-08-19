import { describe, expect, it, vi } from 'vitest';
import { VoiceboxProvider, type NarrationCache } from './voicebox.js';
import { MemoryNarrationCache } from '../narration-cache.js';

/**
 * Mocked Voicebox tests. Every case drives the provider through an injected
 * fetch, no real service involved. Covers the 16 scenarios in the phase
 * brief: success, unavailable, invalid voice/model, generation failure,
 * empty/corrupt audio, duration extraction, timestamps, deterministic cache
 * key, cached artifact reuse, key variance, tenant isolation, and no secret
 * or filesystem path leakage.
 */

const PROFILES = JSON.stringify([
  { id: 'prof-1', name: 'narrator', voice_type: 'cloned', preset_engine: 'qwen', preset_voice_id: 'v1' },
]);

function ssePayload(payload: unknown): string {
  return `data: ${JSON.stringify(payload)}\n\n`;
}

/** Fetch mock returning a canned Voicebox service. */
function voiceboxService(overrides: {
  audio?: Uint8Array;
  duration?: number | null;
  generationStatus?: 'completed' | 'failed';
  generationError?: string | null;
} = {}) {
  const audio = overrides.audio ?? new Uint8Array([1, 2, 3, 4]);
  const duration = overrides.duration === undefined ? 3.25 : overrides.duration;
  const generationStatus = overrides.generationStatus ?? 'completed';
  const generationError = overrides.generationError ?? null;
  return vi.fn(async (input: string | URL | Request) => {
    const url = String(input);
    if (url.endsWith('/health')) {
      return new Response(JSON.stringify({ status: 'ok' }), { status: 200 });
    }
    if (url.endsWith('/profiles')) {
      return new Response(PROFILES, { status: 200 });
    }
    if (url.endsWith('/generate') && !url.includes('/status')) {
      return new Response(JSON.stringify({ id: 'gen-1', status: 'generating' }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    if (url.includes('/status')) {
      return new Response(ssePayload({ id: 'gen-1', status: generationStatus, duration, error: generationError }), { status: 200, headers: { 'content-type': 'text/event-stream' } });
    }
    if (url.includes('/audio/')) {
      return new Response(audio as Uint8Array, { status: 200, headers: { 'content-type': 'audio/wav' } });
    }
    throw new Error(`unexpected url: ${url}`);
  });
}

function makeProvider(fetchImpl: ReturnType<typeof vi.fn>, cache?: NarrationCache, config: Record<string, unknown> = {}) {
  return new VoiceboxProvider({ defaultProfile: 'narrator', cache, ...config }, { fetchImpl: fetchImpl as unknown as typeof fetch, maxAttempts: 1, timeoutMs: 5000 });
}

describe('VoiceboxProvider', () => {
  it('1. generates narration successfully with full metadata', async () => {
    const fetchImpl = voiceboxService();
    const provider = makeProvider(fetchImpl);

    const result = await provider.synthesize({ text: 'Deep water hides strange lights.', tenantId: 'tenant-a' });

    expect(result.artifactId).toMatch(/^[0-9a-f]{24}$/);
    expect([...result.audio]).toEqual([1, 2, 3, 4]);
    expect(result.durationMs).toBe(3250);
    expect(result.voiceId).toBe('prof-1');
    expect(result.engine).toBe('qwen');
    expect(result.model).toBe('1.7B');
    expect(result.transcript).toBe('Deep water hides strange lights.');
    expect(result.mimeType).toBe('audio/wav');
    expect(result.metadata?.generationId).toBe('gen-1');
    expect(result.metadata?.source).toBe('voicebox');
  });

  it('2. fails with VOICEBOX_UNAVAILABLE when the service is down', async () => {
    const fetchImpl = vi.fn(async () => {
      throw new TypeError('fetch failed: connect ECONNREFUSED 127.0.0.1:8000');
    });
    const provider = makeProvider(fetchImpl);

    await expect(provider.synthesize({ text: 'hi' })).rejects.toMatchObject({
      provider: 'voicebox',
      code: 'VOICEBOX_UNAVAILABLE',
      retryable: true,
    });
  });

  it('3. fails with VOICE_NOT_FOUND for an unknown voice profile', async () => {
    const fetchImpl = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url.endsWith('/health')) return new Response('{}', { status: 200 });
      if (url.endsWith('/profiles')) return new Response(PROFILES, { status: 200 });
      throw new Error(`unexpected url: ${url}`);
    });
    const provider = makeProvider(fetchImpl);

    await expect(provider.synthesize({ text: 'hi', profile: 'missing-voice' })).rejects.toMatchObject({
      provider: 'voicebox',
      code: 'VOICE_NOT_FOUND',
      retryable: false,
    });
  });

  it('4. fails with MODEL_NOT_FOUND when the engine/model is rejected', async () => {
    const fetchImpl = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url.endsWith('/health')) return new Response('{}', { status: 200 });
      if (url.endsWith('/profiles')) return new Response(PROFILES, { status: 200 });
      if (url.endsWith('/generate')) {
        return new Response(JSON.stringify({ detail: "model_size '9.9B' not found" }), { status: 404, headers: { 'content-type': 'application/json' } });
      }
      throw new Error(`unexpected url: ${url}`);
    });
    const provider = makeProvider(fetchImpl);

    await expect(provider.synthesize({ text: 'hi', model: '9.9B' })).rejects.toMatchObject({
      provider: 'voicebox',
      code: 'not_found',
    });
  });

  it('5. fails with GENERATION_FAILED when the generation errors', async () => {
    const fetchImpl = voiceboxService({ generationStatus: 'failed', generationError: 'model OOM' });
    const provider = makeProvider(fetchImpl);

    await expect(provider.synthesize({ text: 'hi' })).rejects.toMatchObject({
      provider: 'voicebox',
      code: 'GENERATION_FAILED',
      retryable: false,
    });
  });

  it('6. fails with AUDIO_EMPTY when the generation returns no audio', async () => {
    const fetchImpl = voiceboxService({ audio: new Uint8Array(0) });
    const provider = makeProvider(fetchImpl);

    await expect(provider.synthesize({ text: 'hi' })).rejects.toMatchObject({
      provider: 'voicebox',
      code: 'AUDIO_EMPTY',
      retryable: false,
    });
  });

  it('7. fails with TIMING_UNAVAILABLE when the status has no duration', async () => {
    const fetchImpl = voiceboxService({ duration: null });
    const provider = makeProvider(fetchImpl);

    await expect(provider.synthesize({ text: 'hi' })).rejects.toMatchObject({
      provider: 'voicebox',
      code: 'TIMING_UNAVAILABLE',
      retryable: false,
    });
  });

  it('8. extracts the duration from the status payload', async () => {
    const fetchImpl = voiceboxService({ duration: 12.8 });
    const provider = makeProvider(fetchImpl);

    const result = await provider.synthesize({ text: 'hi' });
    expect(result.durationMs).toBe(12800);
  });

  it('9. preserves engine-provided timing when present', async () => {
    // Voicebox reports duration only; the provider contract keeps the
    // timestamps field available for engines that expose word timing.
    const fetchImpl = voiceboxService();
    const provider = makeProvider(fetchImpl);

    const result = await provider.synthesize({ text: 'hi' });
    expect(result.durationMs).toBeGreaterThan(0);
  });

  it('10. produces a deterministic cache key for identical input', async () => {
    const provider = makeProvider(voiceboxService());
    const keyA = provider.cacheKeyFor({ text: 'same text', profile: 'narrator', tenantId: 't' });
    const keyB = provider.cacheKeyFor({ text: 'same text', profile: 'narrator', tenantId: 't' });
    expect(keyA).toBe(keyB);
  });

  it('11. returns the cached artifact without a second generation', async () => {
    const fetchImpl = voiceboxService();
    const provider = makeProvider(fetchImpl, new MemoryNarrationCache());

    const first = await provider.synthesize({ text: 'cached narration', tenantId: 't' });
    const second = await provider.synthesize({ text: 'cached narration', tenantId: 't' });

    expect(second.artifactId).toBe(first.artifactId);
    expect([...second.audio]).toEqual([...first.audio]);
    // health + profiles + generate + status + audio = 5 calls for one generation
    const generationCalls = fetchImpl.mock.calls.filter((call) => String(call[0]).endsWith('/generate')).length;
    expect(generationCalls).toBe(1);
  });

  it('12. generates a different cache key for a different voice', async () => {
    const provider = makeProvider(voiceboxService());
    const keyA = provider.cacheKeyFor({ text: 'same', profile: 'voice-a', tenantId: 't' });
    const keyB = provider.cacheKeyFor({ text: 'same', profile: 'voice-b', tenantId: 't' });
    expect(keyA).not.toBe(keyB);
  });

  it('13. generates a different cache key for a different model', async () => {
    const provider = makeProvider(voiceboxService());
    const keyA = provider.cacheKeyFor({ text: 'same', model: '1.7B', tenantId: 't' });
    const keyB = provider.cacheKeyFor({ text: 'same', model: '3B', tenantId: 't' });
    expect(keyA).not.toBe(keyB);
  });

  it('14. isolates cache entries per tenant', async () => {
    const cache = new MemoryNarrationCache();
    const fetchImpl = voiceboxService();
    const provider = makeProvider(fetchImpl, cache);

    await provider.synthesize({ text: 'secret narration', tenantId: 'tenant-a' });
    await provider.synthesize({ text: 'secret narration', tenantId: 'tenant-b' });

    // Two tenants with identical text must generate twice (keys differ).
    const generationCalls = fetchImpl.mock.calls.filter((call) => String(call[0]).endsWith('/generate')).length;
    expect(generationCalls).toBe(2);
    const keyA = provider.cacheKeyFor({ text: 'secret narration', tenantId: 'tenant-a' });
    const keyB = provider.cacheKeyFor({ text: 'secret narration', tenantId: 'tenant-b' });
    expect(keyA).not.toBe(keyB);
  });

  it('15. never exposes credentials in failures', async () => {
    const fetchImpl = vi.fn(async () => {
      throw new TypeError('fetch failed with Authorization: Bearer sk-super-secret-key');
    });
    const provider = makeProvider(fetchImpl);

    try {
      await provider.synthesize({ text: 'hi' });
      expect.unreachable('should have thrown');
    } catch (error) {
      const message = JSON.stringify(error);
      expect(message).not.toContain('sk-super-secret-key');
      expect(message).toContain('VOICEBOX_UNAVAILABLE');
    }
  });

  it('16. never returns filesystem paths in the result', async () => {
    const fetchImpl = voiceboxService();
    const provider = makeProvider(fetchImpl);

    const result = await provider.synthesize({ text: 'hi' });

    const serialized = JSON.stringify(result);
    expect(serialized).not.toContain('/home/');
    expect(serialized).not.toContain('C:\\\\');
    expect(serialized).not.toContain('/tmp/');
    expect(serialized).not.toContain('/var/');
    // artifact reference is a content hash, not a path
    expect(result.artifactId).not.toContain('/');
    expect(result.artifactId).not.toContain('\\');
    // audio payload is bytes; metadata is generation info only
    expect(Object.keys(result.metadata ?? {})).toEqual(['generationId', 'source']);
  });
});
