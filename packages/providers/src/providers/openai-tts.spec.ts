import { describe, expect, it, vi } from 'vitest';
import { OpenAiTtsProvider } from './openai-tts.js';

describe('OpenAiTtsProvider', () => {
  it('synthesizes text into mp3 bytes', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(new Response(new Uint8Array([1, 2, 3]), { status: 200 }));
    const provider = new OpenAiTtsProvider({ apiKey: 'test-key' }, { fetchImpl, maxAttempts: 1 });

    const result = await provider.synthesize({ text: 'hello world', speed: 1.25 });

    expect(provider.id).toBe('openai-tts');
    expect(provider.capabilities).toEqual(['tts']);
    expect(result.mimeType).toBe('audio/mpeg');
    expect([...result.audio]).toEqual([1, 2, 3]);

    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://api.openai.com/v1/audio/speech');
    expect((init.headers as Record<string, string>).authorization).toBe('Bearer test-key');
    const body = JSON.parse(String(init.body)) as {
      model: string;
      input: string;
      voice: string;
      speed: number;
      response_format: string;
    };
    expect(body.model).toBe('gpt-4o-mini-tts');
    expect(body.input).toBe('hello world');
    expect(body.voice).toBe('alloy');
    expect(body.speed).toBe(1.25);
    expect(body.response_format).toBe('mp3');
  });

  it('maps the requested format to the matching mime type', async () => {
    const fetchImpl = vi
      .fn()
      .mockImplementation(async () => new Response(new Uint8Array([1]), { status: 200 }));
    const provider = new OpenAiTtsProvider({ apiKey: 'k' }, { fetchImpl, maxAttempts: 1 });

    const wav = await provider.synthesize({ text: 'a', format: 'wav' });
    expect(wav.mimeType).toBe('audio/wav');

    const ogg = await provider.synthesize({ text: 'a', format: 'ogg' });
    expect(ogg.mimeType).toBe('audio/ogg');
  });

  it('maps a 429 response to a retryable rate_limited failure', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response('slow down', { status: 429 }));
    const provider = new OpenAiTtsProvider({ apiKey: 'k' }, { fetchImpl, maxAttempts: 1 });

    await expect(provider.synthesize({ text: 'hi' })).rejects.toMatchObject({
      provider: 'openai-tts',
      code: 'rate_limited',
      retryable: true,
    });
  });

  it('maps a 401 response to a non-retryable auth failure', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response('bad key', { status: 401 }));
    const provider = new OpenAiTtsProvider({ apiKey: 'k' }, { fetchImpl, maxAttempts: 1 });

    await expect(provider.synthesize({ text: 'hi' })).rejects.toMatchObject({
      provider: 'openai-tts',
      code: 'auth',
      retryable: false,
    });
  });
});
