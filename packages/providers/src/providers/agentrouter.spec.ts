import { describe, expect, it, vi } from 'vitest';
import { AgentRouterProvider } from './agentrouter.js';

function makeFetch(body: unknown, status = 200) {
  return vi.fn(async (_input: string | URL | Request, _init?: RequestInit) =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }),
  );
}

describe('AgentRouterProvider', () => {
  it('posts chat completions to the configured base URL', async () => {
    const fetchImpl = makeFetch({
      choices: [{ message: { content: 'hello from claude' } }],
      usage: { prompt_tokens: 10, completion_tokens: 5 },
      model: 'claude-sonnet-4-5',
    });
    const provider = new AgentRouterProvider({ apiKey: 'sk-test', baseUrl: 'https://router.test/v1' }, { fetchImpl });
    const result = await provider.complete({
      messages: [{ role: 'user', content: 'hi' }],
      maxTokens: 50,
    });
    expect(result.text).toBe('hello from claude');
    expect(result.model).toBe('claude-sonnet-4-5');
    expect(fetchImpl).toHaveBeenCalledOnce();
    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://router.test/v1/chat/completions');
    const headers = init.headers as Record<string, string>;
    expect(headers.authorization).toBe('Bearer sk-test');
  });

  it('defaults to the agentrouter.org base URL', () => {
    const provider = new AgentRouterProvider({ apiKey: 'sk-test' });
    expect(provider.id).toBe('agentrouter');
    expect(provider.capabilities).toContain('llm');
  });

  it('parses structured output when jsonSchema is requested', async () => {
    const fetchImpl = makeFetch({
      choices: [{ message: { content: '{"ok":true}' } }],
      usage: {},
      model: 'claude-sonnet-4-5',
    });
    const provider = new AgentRouterProvider({ apiKey: 'sk-test' }, { fetchImpl });
    const result = await provider.complete({
      messages: [{ role: 'user', content: 'json' }],
      jsonSchema: { type: 'object', properties: { ok: { type: 'boolean' } } },
    });
    expect(result.structured).toEqual({ ok: true });
  });

  it('normalizes HTTP errors to provider failures', async () => {
    const fetchImpl = makeFetch({ error: 'invalid key' }, 401);
    const provider = new AgentRouterProvider({ apiKey: 'sk-bad' }, { fetchImpl });
    await expect(provider.complete({ messages: [{ role: 'user', content: 'hi' }] })).rejects.toMatchObject({
      code: 'auth',
      retryable: false,
    });
  });
});
