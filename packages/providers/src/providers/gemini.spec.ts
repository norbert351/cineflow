import { describe, expect, it, vi } from 'vitest';
import type { LlmRequest } from '../families.js';
import { GeminiProvider } from './gemini.js';

const API_KEY = 'test-gemini-key';

const REQUEST: LlmRequest = {
  messages: [
    { role: 'system', content: 'You are a film critic.' },
    { role: 'user', content: 'Summarize the plot.' },
  ],
};

describe('GeminiProvider', () => {
  it('returns a normalized LlmResult on success', async () => {
    const fetchImpl = vi.fn(
      async (_input: string | URL | Request, _init?: RequestInit): Promise<Response> =>
        new Response(
          JSON.stringify({
            candidates: [{ content: { parts: [{ text: 'A director edits a film.' }] } }],
            usageMetadata: { promptTokenCount: 42, completionTokenCount: 7 },
            modelVersion: 'gemini-2.0-flash',
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
    );
    const provider = new GeminiProvider({ apiKey: API_KEY }, { fetchImpl });
    const result = await provider.complete(REQUEST);

    expect(result.text).toBe('A director edits a film.');
    expect(result.usage.inputTokens).toBe(42);
    expect(result.usage.outputTokens).toBe(7);
    expect(result.usage.costUsd).toBeCloseTo(0.0000231, 12);
    expect(result.model).toBe('gemini-2.0-flash');
    expect(result.structured).toBeUndefined();
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(fetchImpl).toHaveBeenCalledWith(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${API_KEY}`,
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({ 'content-type': 'application/json' }),
      }),
    );

    const init = fetchImpl.mock.calls[0]?.[1];
    const body = JSON.parse(String(init?.body)) as {
      contents?: Array<{ role: string; parts: Array<{ text: string }> }>;
      systemInstruction?: { parts: Array<{ text: string }> };
    };
    expect(body.contents).toEqual([{ role: 'user', parts: [{ text: 'Summarize the plot.' }] }]);
    expect(body.systemInstruction).toEqual({ parts: [{ text: 'You are a film critic.' }] });
  });

  it('parses structured output when jsonSchema is provided', async () => {
    const fetchImpl = vi.fn(
      async (_input: string | URL | Request, _init?: RequestInit): Promise<Response> =>
        new Response(
          JSON.stringify({
            candidates: [{ content: { parts: [{ text: '{"title":"Noir","rating":8}' }] } }],
            usageMetadata: { promptTokenCount: 10, completionTokenCount: 5 },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
    );
    const provider = new GeminiProvider({ apiKey: API_KEY }, { fetchImpl });
    const jsonSchema = { type: 'object', properties: { title: { type: 'string' } } };
    const result = await provider.complete({ ...REQUEST, schemaName: 'movie', jsonSchema });

    expect(result.structured).toEqual({ title: 'Noir', rating: 8 });
    const init = fetchImpl.mock.calls[0]?.[1];
    const body = JSON.parse(String(init?.body)) as { generationConfig?: Record<string, unknown> };
    expect(body.generationConfig).toMatchObject({
      responseMimeType: 'application/json',
      responseSchema: jsonSchema,
    });
  });

  it('maps http 429 to a retryable rate_limited failure', async () => {
    const fetchImpl = vi.fn(
      async (_input: string | URL | Request, _init?: RequestInit): Promise<Response> =>
        new Response('too many requests', { status: 429 }),
    );
    const provider = new GeminiProvider({ apiKey: API_KEY }, { fetchImpl, maxAttempts: 1 });
    await expect(provider.complete(REQUEST)).rejects.toMatchObject({
      provider: 'gemini',
      code: 'rate_limited',
      retryable: true,
    });
  });

  it('maps http 401 to a non-retryable auth failure', async () => {
    const fetchImpl = vi.fn(
      async (_input: string | URL | Request, _init?: RequestInit): Promise<Response> =>
        new Response('unauthorized', { status: 401 }),
    );
    const provider = new GeminiProvider({ apiKey: API_KEY }, { fetchImpl, maxAttempts: 1 });
    await expect(provider.complete(REQUEST)).rejects.toMatchObject({
      provider: 'gemini',
      code: 'auth',
      retryable: false,
    });
  });
});
