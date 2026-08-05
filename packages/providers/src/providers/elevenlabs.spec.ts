import { describe, expect, it, vi } from 'vitest';
import { ElevenLabsProvider } from './elevenlabs.js';

describe('ElevenLabsProvider', () => {
  it('synthesizes text into mp3 bytes with the default voice', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(new Response(new Uint8Array([1, 2, 3]), { status: 200 }));
    const provider = new ElevenLabsProvider({ apiKey: 'test-key' }, { fetchImpl, maxAttempts: 1 });

    const result = await provider.synthesize({ text: 'hello world' });

    expect(provider.id).toBe('elevenlabs');
    expect(provider.capabilities).toEqual(['tts']);
    expect(result.mimeType).toBe('audio/mpeg');
    expect([...result.audio]).toEqual([1, 2, 3]);

    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(
      'https://api.elevenlabs.io/v1/text-to-speech/21m00Tcm4TlvDq8ikWAM',
    );
    expect((init.headers as Record<string, string>)['xi-api-key']).toBe('test-key');
    const body = JSON.parse(String(init.body)) as {
      text: string;
      model_id: string;
      voice_settings: { stability: number; similarity_boost: number };
    };
    expect(body.text).toBe('hello world');
    expect(body.model_id).toBe('eleven_multilingual_v2');
    expect(body.voice_settings).toEqual({ stability: 0.5, similarity_boost: 0.75 });
  });

  it('uses the configured voice id in the url', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response(new Uint8Array([1]), { status: 200 }));
    const provider = new ElevenLabsProvider(
      { apiKey: 'k', defaultVoiceId: 'custom-voice' },
      { fetchImpl, maxAttempts: 1 },
    );

    await provider.synthesize({ text: 'a', voice: 'requested-voice' });

    const [url] = fetchImpl.mock.calls[0] as [string];
    expect(url).toBe('https://api.elevenlabs.io/v1/text-to-speech/requested-voice');
  });

  it('maps a 429 response to a retryable rate_limited failure', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response('slow down', { status: 429 }));
    const provider = new ElevenLabsProvider({ apiKey: 'k' }, { fetchImpl, maxAttempts: 1 });

    await expect(provider.synthesize({ text: 'hi' })).rejects.toMatchObject({
      provider: 'elevenlabs',
      code: 'rate_limited',
      retryable: true,
    });
  });

  it('maps a 401 response to a non-retryable auth failure', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response('bad key', { status: 401 }));
    const provider = new ElevenLabsProvider({ apiKey: 'k' }, { fetchImpl, maxAttempts: 1 });

    await expect(provider.synthesize({ text: 'hi' })).rejects.toMatchObject({
      provider: 'elevenlabs',
      code: 'auth',
      retryable: false,
    });
  });
});
