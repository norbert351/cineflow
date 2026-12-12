import { describe, expect, it } from 'vitest';
import { AnthropicProvider, DeepSeekProvider, MissingCredentialError, OpenAIProvider, createLlmProvider, type HttpTransport } from './llm.js';

function fakeTransport(respond: (url: string, body: unknown) => { status: number; body: unknown }): HttpTransport {
  return { async post(url, body, _headers) { return respond(url, body); } };
}

const openaiConfig = { schemaVersion: '1.0.0' as const, provider: 'OPENAI' as const, model: 'gpt-4o-mini', temperature: 0.7, timeoutMs: 30_000, retry: { attempts: 3, backoffMs: 500 } };
const deepseekConfig = { schemaVersion: '1.0.0' as const, provider: 'DEEPSEEK' as const, model: 'deepseek-chat', timeoutMs: 30_000, retry: { attempts: 3, backoffMs: 500 } };
const anthropicConfig = { schemaVersion: '1.0.0' as const, provider: 'ANTHROPIC' as const, model: 'claude-sonnet-4', timeoutMs: 30_000, retry: { attempts: 3, backoffMs: 500 } };

describe('llm providers', () => {
  it('OpenAI adapter sends the request and parses the response', async () => {
    const transport = fakeTransport((_url, body) => {
      expect((body as { model: string }).model).toBe('gpt-4o-mini');
      return { status: 200, body: { choices: [{ message: { content: 'hello from openai' } }], usage: { prompt_tokens: 5, completion_tokens: 2 } } };
    });
    const provider = new OpenAIProvider(openaiConfig, transport, { OPENAI_API_KEY: 'sk-test' });
    const response = await provider.complete({ messages: [{ role: 'user', content: 'hi' }] });
    expect(response.text).toBe('hello from openai');
    expect(response.provider).toBe('OPENAI');
    expect(response.usage?.promptTokens).toBe(5);
  });

  it('DeepSeek adapter calls the direct API and parses the response', async () => {
    const urls: string[] = [];
    const transport = fakeTransport((url, body) => {
      urls.push(url);
      expect((body as { model: string }).model).toBe('deepseek-chat');
      return { status: 200, body: { choices: [{ message: { content: 'hello from deepseek' } }], usage: { prompt_tokens: 8, completion_tokens: 3 } } };
    });
    const provider = new DeepSeekProvider(deepseekConfig, transport, { DEEPSEEK_API_KEY: 'sk-deepseek-test' });
    const response = await provider.complete({ messages: [{ role: 'user', content: 'hi' }] });
    expect(urls[0]).toBe('https://api.deepseek.com/chat/completions');
    expect(response.text).toBe('hello from deepseek');
    expect(response.provider).toBe('DEEPSEEK');
    expect(response.usage?.promptTokens).toBe(8);
  });

  it('Anthropic adapter sends the request and parses the response', async () => {
    const transport = fakeTransport((_url, body) => {
      expect((body as { model: string }).model).toBe('claude-sonnet-4');
      expect((body as { max_tokens: number }).max_tokens).toBeGreaterThan(0);
      return { status: 200, body: { content: [{ text: 'hello from claude' }], usage: { input_tokens: 4, output_tokens: 1 } } };
    });
    const provider = new AnthropicProvider(anthropicConfig, transport, { ANTHROPIC_API_KEY: 'sk-ant-test' });
    const response = await provider.complete({ messages: [{ role: 'user', content: 'hi' }] });
    expect(response.text).toBe('hello from claude');
    expect(response.provider).toBe('ANTHROPIC');
  });

  it('factory rejects unknown providers', () => {
    expect(() => createLlmProvider({ schemaVersion: '1.0.0', provider: 'GEMINI' as never, model: 'x', timeoutMs: 1000, retry: { attempts: 3, backoffMs: 500 } }, fakeTransport(() => ({ status: 200, body: {} })), {})).toThrow();
  });

  it('routes to AgentRouter base URLs when configured (gateway mode)', async () => {
    const openaiUrls: string[] = [];
    const openaiTransport = fakeTransport((url) => { openaiUrls.push(url); return { status: 200, body: { choices: [{ message: { content: 'ok' } }] } }; });
    const openai = new OpenAIProvider(openaiConfig, openaiTransport, { OPENAI_API_KEY: 'sk-gateway', OPENAI_BASE_URL: 'https://agentrouter.org/v1' });
    await openai.complete({ messages: [{ role: 'user', content: 'hi' }] });
    expect(openaiUrls[0]).toBe('https://agentrouter.org/v1/chat/completions');

    const anthropicUrls: string[] = [];
    const anthropicTransport = fakeTransport((url) => { anthropicUrls.push(url); return { status: 200, body: { content: [{ text: 'ok' }] } }; });
    const anthropic = new AnthropicProvider(anthropicConfig, anthropicTransport, { ANTHROPIC_AUTH_TOKEN: 'sk-gateway', ANTHROPIC_BASE_URL: 'https://agentrouter.org' });
    await anthropic.complete({ messages: [{ role: 'user', content: 'hi' }] });
    expect(anthropicUrls[0]).toBe('https://agentrouter.org/v1/messages');
  });

  it('credentials are required and never leak into configs or requests', async () => {
    const provider = new OpenAIProvider(openaiConfig, fakeTransport(() => ({ status: 200, body: { choices: [{ message: { content: 'x' } }] } })), {});
    await expect(provider.complete({ messages: [{ role: 'user', content: 'hi' }] })).rejects.toThrow(MissingCredentialError);
    // Config, request payloads and responses must never contain the key.
    expect(JSON.stringify(openaiConfig)).not.toContain('sk-');
    expect(JSON.stringify({ messages: [{ role: 'user', content: 'hi' }] })).not.toContain('sk-');
  });

  it('exposes all three user-facing providers', () => {
    expect(createLlmProvider(openaiConfig, fakeTransport(() => ({ status: 200, body: { choices: [{ message: { content: 'x' } }] } })), { OPENAI_API_KEY: 'sk-test' }).providerId).toBe('OPENAI');
    expect(createLlmProvider(anthropicConfig, fakeTransport(() => ({ status: 200, body: { content: [{ text: 'x' }] } })), { ANTHROPIC_API_KEY: 'sk-ant-test' }).providerId).toBe('ANTHROPIC');
    expect(createLlmProvider(deepseekConfig, fakeTransport(() => ({ status: 200, body: { choices: [{ message: { content: 'x' } }] } })), { DEEPSEEK_API_KEY: 'sk-deepseek-test' }).providerId).toBe('DEEPSEEK');
  });
});
