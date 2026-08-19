import { describe, expect, it, vi } from 'vitest';
import type { LlmRequest } from '../families.js';
import { ClaudeProvider } from './claude.js';

const API_KEY = 'test-claude-key';

const REQUEST: LlmRequest = {
  messages: [
    { role: 'system', content: 'You are a film critic.' },
    { role: 'user', content: 'Summarize the plot.' },
  ],
};

describe('ClaudeProvider', () => {
  it('returns a normalized LlmResult on success', async () => {
    const fetchImpl = vi.fn(
      async (_input: string | URL | Request, _init?: RequestInit): Promise<Response> =>
        new Response(
          JSON.stringify({
            content: [{ type: 'text', text: 'A director edits a film.' }],
            usage: { input_tokens: 100, output_tokens: 20 },
            model: 'claude-sonnet-4-5',
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
    );
    const provider = new ClaudeProvider({ apiKey: API_KEY }, { fetchImpl });
    const result = await provider.complete(REQUEST);

    expect(result.text).toBe('A director edits a film.');
    expect(result.usage.inputTokens).toBe(100);
    expect(result.usage.outputTokens).toBe(20);
    expect(result.usage.costUsd).toBeCloseTo(0.0006, 12);
    expect(result.model).toBe('claude-sonnet-4-5');
    expect(result.structured).toBeUndefined();
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(fetchImpl).toHaveBeenCalledWith(
      'https://api.anthropic.com/v1/messages',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({
          'x-api-key': API_KEY,
          'anthropic-version': '2023-06-01',
          'content-type': 'application/json',
        }),
      }),
    );

    const init = fetchImpl.mock.calls[0]?.[1];
    const body = JSON.parse(String(init?.body)) as {
      model: string;
      max_tokens: number;
      system?: string;
      messages: Array<{ role: string; content: string }>;
    };
    expect(body.model).toBe('claude-sonnet-4-5');
    expect(body.max_tokens).toBe(1024);
    expect(body.system).toBe('You are a film critic.');
    expect(body.messages).toEqual([{ role: 'user', content: 'Summarize the plot.' }]);
  });

  it('targets a custom base URL with Bearer auth (AgentRouter style)', async () => {
    const fetchImpl = vi.fn(
      async (_input: string | URL | Request, _init?: RequestInit): Promise<Response> =>
        new Response(
          JSON.stringify({
            content: [{ type: 'text', text: 'OK' }],
            usage: { input_tokens: 4, output_tokens: 2 },
            model: 'claude-opus-4-6',
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
    );
    const provider = new ClaudeProvider(
      { apiKey: 'gateway-token', baseUrl: 'https://agentrouter.org', defaultModel: 'claude-opus-4-6', bearerAuth: true },
      { fetchImpl },
    );
    const result = await provider.complete({ messages: [{ role: 'user', content: 'hi' }] });

    expect(result.text).toBe('OK');
    expect(fetchImpl).toHaveBeenCalledWith('https://agentrouter.org/v1/messages', expect.anything());
    const init = fetchImpl.mock.calls[0]?.[1] as RequestInit;
    const headers = init.headers as Record<string, string>;
    expect(headers.authorization).toBe('Bearer gateway-token');
    expect(headers['x-api-key']).toBeUndefined();
    expect(init.body).toContain('"model":"claude-opus-4-6"');
  });

  it('parses structured output when jsonSchema is provided', async () => {
    const fetchImpl = vi.fn(
      async (_input: string | URL | Request, _init?: RequestInit): Promise<Response> =>
        new Response(
          JSON.stringify({
            content: [{ type: 'text', text: '{"title":"Noir","rating":8}' }],
            usage: { input_tokens: 10, output_tokens: 5 },
            model: 'claude-sonnet-4-5',
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
    );
    const provider = new ClaudeProvider({ apiKey: API_KEY }, { fetchImpl });
    const result = await provider.complete({
      ...REQUEST,
      maxTokens: 256,
      jsonSchema: { type: 'object', properties: { title: { type: 'string' } } },
    });

    expect(result.structured).toEqual({ title: 'Noir', rating: 8 });
    const init = fetchImpl.mock.calls[0]?.[1];
    const body = JSON.parse(String(init?.body)) as { max_tokens?: number };
    expect(body.max_tokens).toBe(256);
  });

  it('maps http 429 to a retryable rate_limited failure', async () => {
    const fetchImpl = vi.fn(
      async (_input: string | URL | Request, _init?: RequestInit): Promise<Response> =>
        new Response('too many requests', { status: 429 }),
    );
    const provider = new ClaudeProvider({ apiKey: API_KEY }, { fetchImpl, maxAttempts: 1 });
    await expect(provider.complete(REQUEST)).rejects.toMatchObject({
      provider: 'claude',
      code: 'rate_limited',
      retryable: true,
    });
  });

  it('maps http 401 to a non-retryable auth failure', async () => {
    const fetchImpl = vi.fn(
      async (_input: string | URL | Request, _init?: RequestInit): Promise<Response> =>
        new Response('unauthorized', { status: 401 }),
    );
    const provider = new ClaudeProvider({ apiKey: API_KEY }, { fetchImpl, maxAttempts: 1 });
    await expect(provider.complete(REQUEST)).rejects.toMatchObject({
      provider: 'claude',
      code: 'auth',
      retryable: false,
    });
  });
});
