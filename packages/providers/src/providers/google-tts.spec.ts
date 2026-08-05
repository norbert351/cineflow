import { describe, expect, it, vi } from 'vitest';
import { GoogleTtsProvider } from './google-tts.js';

describe('GoogleTtsProvider', () => {
  it('synthesizes text into mp3 bytes', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ audioContent: Buffer.from([1, 2, 3]).toString('base64') }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );
    const provider = new GoogleTtsProvider({ apiKey: 'test-key' }, { fetchImpl, maxAttempts: 1 });

    const result = await provider.synthesize({ text: 'hello world' });

    expect(provider.id).toBe('google-tts');
    expect(provider.capabilities).toEqual(['tts']);
    expect(result.mimeType).toBe('audio/mpeg');
    expect([...result.audio]).toEqual([1, 2, 3]);

    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(url).toContain('https://texttospeech.googleapis.com/v1/text:synthesize');
    expect(url).toContain('key=test-key');
    const body = JSON.parse(String(init.body)) as {
      input: { text: string };
      voice: { languageCode: string; name: string };
      audioConfig: { audioEncoding: string };
    };
    expect(body.input.text).toBe('hello world');
    expect(body.voice.languageCode).toBe('en-US');
    expect(body.voice.name).toBe('en-US-Chirp3-HD-Falcon');
    expect(body.audioConfig.audioEncoding).toBe('MP3');
  });

  it('uses the configured default voice and per-request voice override', async () => {
    const fetchImpl = vi.fn().mockImplementation(
      async () => new Response(JSON.stringify({ audioContent: '' }), { status: 200 }),
    );
    const provider = new GoogleTtsProvider(
      { apiKey: 'k', defaultVoice: 'en-US-Studio-M' },
      { fetchImpl, maxAttempts: 1 },
    );

    await provider.synthesize({ text: 'a' });
    const [_, init1] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect((JSON.parse(String(init1.body)) as { voice: { name: string } }).voice.name).toBe(
      'en-US-Studio-M',
    );

    await provider.synthesize({ text: 'b', voice: 'en-US-Chirp3-HD-Owl' });
    const [__, init2] = fetchImpl.mock.calls[1] as [string, RequestInit];
    expect((JSON.parse(String(init2.body)) as { voice: { name: string } }).voice.name).toBe(
      'en-US-Chirp3-HD-Owl',
    );
  });

  it('maps a 429 response to a retryable rate_limited failure', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response('slow down', { status: 429 }));
    const provider = new GoogleTtsProvider({ apiKey: 'k' }, { fetchImpl, maxAttempts: 1 });

    await expect(provider.synthesize({ text: 'hi' })).rejects.toMatchObject({
      provider: 'google-tts',
      code: 'rate_limited',
      retryable: true,
    });
  });

  it('maps a 401 response to a non-retryable auth failure', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response('bad key', { status: 401 }));
    const provider = new GoogleTtsProvider({ apiKey: 'k' }, { fetchImpl, maxAttempts: 1 });

    await expect(provider.synthesize({ text: 'hi' })).rejects.toMatchObject({
      provider: 'google-tts',
      code: 'auth',
      retryable: false,
    });
  });
});
