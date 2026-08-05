import { describe, expect, it, vi } from 'vitest';
import type { LlmRequest } from '../families.js';
import { OpenRouterProvider } from './openrouter.js';

const API_KEY = 'test-openrouter-key';

const REQUEST: LlmRequest = {
  messages: [
    { role: 'system', content: 'You are a film critic.' },
    { role: 'user', content: 'Summarize the plot.' },
  ],
};

describe('OpenRouterProvider', () => {
  it('returns a normalized LlmResult on success', async () => {
    const fetchImpl = vi.fn(
      async (_input: string | URL | Request, _init?: RequestInit): Promise<Response> =>
        new Response(
          JSON.stringify({
            choices: [{ message: { content: 'A director edits a film.' } }],
            usage: { prompt_tokens: 50, completion_tokens: 10 },
            model: 'openai/gpt-4o',
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
    );
    const provider = new OpenRouterProvider({ apiKey: API_KEY }, { fetchImpl });
    const result = await provider.complete(REQUEST);

    expect(result.text).toBe('A director edits a film.');
    expect(result.usage.inputTokens).toBe(50);
    expect(result.usage.outputTokens).toBe(10);
    expect(result.usage.costUsd).toBeCloseTo(0.000225, 12);
    expect(result.model).toBe('openai/gpt-4o');
    expect(result.structured).toBeUndefined();
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(fetchImpl).toHaveBeenCalledWith(
      'https://openrouter.ai/api/v1/chat/completions',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({
          authorization: `Bearer ${API_KEY}`,
          'content-type': 'application/json',
        }),
      }),
    );

    const init = fetchImpl.mock.calls[0]?.[1];
    const body = JSON.parse(String(init?.body)) as {
      model: string;
      messages: Array<{ role: string; content: string }>;
    };
    expect(body.model).toBe('openai/gpt-4o');
    expect(body.messages).toEqual(REQUEST.messages);
  });

  it('parses structured output when jsonSchema is provided', async () => {
    const fetchImpl = vi.fn(
      async (_input: string | URL | Request, _init?: RequestInit): Promise<Response> =>
        new Response(
          JSON.stringify({
            choices: [{ message: { content: '{"title":"Noir","rating":8}' } }],
            usage: { prompt_tokens: 10, completion_tokens: 5 },
            model: 'openai/gpt-4o',
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
    );
    const provider = new OpenRouterProvider({ apiKey: API_KEY }, { fetchImpl });
    const jsonSchema = { type: 'object', properties: { title: { type: 'string' } } };
    const result = await provider.complete({ ...REQUEST, schemaName: 'movie', jsonSchema });

    expect(result.structured).toEqual({ title: 'Noir', rating: 8 });
    const init = fetchImpl.mock.calls[0]?.[1];
    const body = JSON.parse(String(init?.body)) as { response_format?: Record<string, unknown> };
    expect(body.response_format).toEqual({
      type: 'json_schema',
      json_schema: { name: 'movie', schema: jsonSchema },
    });
  });

  it('maps http 429 to a retryable rate_limited failure', async () => {
    const fetchImpl = vi.fn(
      async (_input: string | URL | Request, _init?: RequestInit): Promise<Response> =>
        new Response('too many requests', { status: 429 }),
    );
    const provider = new OpenRouterProvider({ apiKey: API_KEY }, { fetchImpl, maxAttempts: 1 });
    await expect(provider.complete(REQUEST)).rejects.toMatchObject({
      provider: 'openrouter',
      code: 'rate_limited',
      retryable: true,
    });
  });

  it('maps http 401 to a non-retryable auth failure', async () => {
    const fetchImpl = vi.fn(
      async (_input: string | URL | Request, _init?: RequestInit): Promise<Response> =>
        new Response('unauthorized', { status: 401 }),
    );
    const provider = new OpenRouterProvider({ apiKey: API_KEY }, { fetchImpl, maxAttempts: 1 });
    await expect(provider.complete(REQUEST)).rejects.toMatchObject({
      provider: 'openrouter',
      code: 'auth',
      retryable: false,
    });
  });
});
