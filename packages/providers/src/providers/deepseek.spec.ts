import { describe, expect, it, vi } from 'vitest';
import { DeepSeekProvider } from './deepseek.js';

describe('DeepSeekProvider', () => {
  it('calls the direct DeepSeek chat completions API and normalizes usage', async () => {
    const fetchImpl = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      expect(new Headers(init?.headers).get('authorization')).toBe('Bearer test-key');
      return new Response(JSON.stringify({
        model: 'deepseek-chat',
        choices: [{ message: { content: '{"answer":"ready"}' } }],
        usage: { prompt_tokens: 100, completion_tokens: 20 },
      }), { status: 200 });
    });
    const provider = new DeepSeekProvider({
      apiKey: 'test-key', inputCostPerMillionUsd: 0.2, outputCostPerMillionUsd: 0.8,
    }, { fetchImpl });
    const result = await provider.complete({
      messages: [{ role: 'user', content: 'Return JSON' }],
      jsonSchema: { type: 'object', properties: { answer: { type: 'string' } } },
    });
    expect(String(fetchImpl.mock.calls[0]?.[0])).toBe('https://api.deepseek.com/chat/completions');
    expect(result.model).toBe('deepseek-chat');
    expect(result.structured).toEqual({ answer: 'ready' });
    expect(result.usage.costUsd).toBeCloseTo(0.000036);
  });
});
