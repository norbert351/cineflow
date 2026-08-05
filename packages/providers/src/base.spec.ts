import { describe, expect, it, vi } from 'vitest';
import { ProviderBase } from './base.js';
import { failureFromError, failureFromHttpStatus, timeoutFailure } from './errors.js';
import { ProviderRegistry } from './registry.js';
import type { ProviderOptions } from './types.js';

class TestProvider extends ProviderBase {
  readonly id = 'openai' as const;
  readonly capabilities = ['llm'] as const;

  constructor(options: ProviderOptions = {}) {
    super(options);
  }

  call = (operation: (signal: AbortSignal) => Promise<string>) => this.run(operation);
}

describe('ProviderBase', () => {
  it('returns the result on success and records metrics', async () => {
    const provider = new TestProvider();
    const result = await provider.call(async () => 'ok');
    expect(result).toBe('ok');
    const metrics = provider.metrics();
    expect(metrics.calls).toBe(1);
    expect(metrics.failures).toBe(0);
    expect(metrics.totalLatencyMs).toBeGreaterThanOrEqual(0);
  });

  it('retries retryable failures with backoff then throws the failure', async () => {
    const fetchImpl = vi.fn(async (_input: string | URL | Request, _init?: RequestInit) => new Response('{"error":"overloaded"}', { status: 503 }));
    const provider = new TestProvider({ fetchImpl, maxAttempts: 3, baseBackoffMs: 1 });
    let attempts = 0;
    await expect(
      provider.call(async () => {
        attempts += 1;
        const response = await fetchImpl('https://x');
        throw failureFromHttpStatus('openai', response.status, await response.text());
      }),
    ).rejects.toMatchObject({ code: 'server', retryable: true });
    expect(attempts).toBe(3);
    expect(provider.metrics().retries).toBe(2);
    expect(provider.metrics().failures).toBe(1);
  });

  it('does not retry permanent failures', async () => {
    const provider = new TestProvider({ maxAttempts: 3, baseBackoffMs: 1 });
    let attempts = 0;
    await expect(
      provider.call(async () => {
        attempts += 1;
        throw failureFromHttpStatus('openai', 401, 'bad key');
      }),
    ).rejects.toMatchObject({ code: 'auth', retryable: false });
    expect(attempts).toBe(1);
  });

  it('aborts long-running calls at the timeout', async () => {
    const provider = new TestProvider({ timeoutMs: 20, maxAttempts: 1 });
    await expect(
      provider.call((signal) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(timeoutFailure('openai'))))),
    ).rejects.toMatchObject({ code: 'timeout', retryable: true });
  });

  it('normalizes thrown errors through failureFromError', () => {
    const failure = failureFromError('openai', new Error('ECONNREFUSED', { cause: undefined }));
    expect(failure.code).toBe('unknown');
    const network = failureFromError('openai', Object.assign(new Error('refused'), { code: 'ECONNREFUSED' }));
    expect(network).toMatchObject({ code: 'network', retryable: true });
  });

  it('health reflects recorded failures', async () => {
    const provider = new TestProvider({ maxAttempts: 1 });
    expect((await provider.health()).healthy).toBe(true);
    await expect(provider.call(async () => {
      throw failureFromHttpStatus('openai', 500, 'boom');
    })).rejects.toBeTruthy();
    const health = await provider.health();
    expect(health.healthy).toBe(false);
    expect(health.detail).toContain('server');
  });
});

describe('ProviderRegistry', () => {
  it('registers, resolves, and queries by capability', () => {
    const registry = new ProviderRegistry();
    const provider = new TestProvider();
    registry.register(provider);
    expect(registry.get('openai')).toBe(provider);
    expect(registry.has('openai')).toBe(true);
    expect(registry.byCapability('llm').map((p) => p.id)).toEqual(['openai']);
    expect(registry.byCapability('storage')).toEqual([]);
    expect(() => registry.register(provider)).toThrow(/already registered/);
    expect(() => registry.get('pexels')).toThrow(/not registered/);
  });
});
