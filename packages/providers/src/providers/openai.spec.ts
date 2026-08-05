import { describe, expect, it, vi } from 'vitest';
import { OpenAIProvider, estimateOpenAiCost } from './openai.js';

function makeFetch(body: unknown, status = 200) {
  return vi.fn(async (_input: string | URL | Request, _init?: RequestInit) =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }),
  );
}

describe('OpenAIProvider', () => {
  it('normalizes chat completions into LlmResult', async () => {
    const fetchImpl = makeFetch({
      choices: [{ message: { content: 'hello world' } }],
      usage: { prompt_tokens: 10, completion_tokens: 5 },
      model: 'gpt-4o-mini',
    });
    const provider = new OpenAIProvider({ apiKey: 'k' }, { fetchImpl });
    const result = await provider.complete({ messages: [{ role: 'user', content: 'hi' }] });
    expect(result.text).toBe('hello world');
    expect(result.usage.inputTokens).toBe(10);
    expect(result.usage.outputTokens).toBe(5);
    expect(result.model).toBe('gpt-4o-mini');
    expect(fetchImpl).toHaveBeenCalledWith(
      'https://api.openai.com/v1/chat/completions',
      expect.objectContaining({
        headers: expect.objectContaining({ authorization: 'Bearer k' }),
      }),
    );
  });

  it('parses structured output when jsonSchema is set', async () => {
    const fetchImpl = makeFetch({
      choices: [{ message: { content: '{"ok":true}' } }],
      usage: {},
      model: 'gpt-4o-mini',
    });
    const provider = new OpenAIProvider({ apiKey: 'k' }, { fetchImpl });
    const result = await provider.complete({
      messages: [{ role: 'user', content: 'do it' }],
      jsonSchema: { type: 'object' },
      schemaName: 'result',
    });
    expect(result.structured).toEqual({ ok: true });
    const body = JSON.parse((fetchImpl.mock.calls[0]?.[1]?.body as string) ?? '{}');
    expect(body.response_format.type).toBe('json_schema');
  });

  it('normalizes 429 to retryable rate_limited failure', async () => {
    const fetchImpl = makeFetch({ error: 'slow down' }, 429);
    const provider = new OpenAIProvider({ apiKey: 'k' }, { fetchImpl, maxAttempts: 1 });
    await expect(provider.complete({ messages: [{ role: 'user', content: 'x' }] })).rejects.toMatchObject({
      code: 'rate_limited',
      retryable: true,
    });
  });

  it('normalizes 401 to permanent auth failure', async () => {
    const fetchImpl = makeFetch({ error: 'bad key' }, 401);
    const provider = new OpenAIProvider({ apiKey: 'k' }, { fetchImpl, maxAttempts: 1 });
    await expect(provider.complete({ messages: [{ role: 'user', content: 'x' }] })).rejects.toMatchObject({
      code: 'auth',
      retryable: false,
    });
  });
});

describe('estimateOpenAiCost', () => {
  it('uses model pricing tables', () => {
    expect(estimateOpenAiCost(1_000_000, 0, 'gpt-4o')).toBeCloseTo(2.5);
    expect(estimateOpenAiCost(0, 1_000_000, 'gpt-4o')).toBeCloseTo(10);
    expect(estimateOpenAiCost(1_000_000, 0, 'unknown-model')).toBeCloseTo(1);
  });
});
