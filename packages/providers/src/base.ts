import type { ProviderCapability, ProviderFailure, ProviderId } from '@cineflow/shared';
import { failureFromError, failureFromHttpStatus } from './errors.js';
import type { HttpFetch, Provider, ProviderHealth, ProviderMetrics, ProviderOptions } from './types.js';

/** True when the thrown value is already a normalized ProviderFailure. */
function isProviderFailure(value: unknown): value is ProviderFailure {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as { code?: unknown; retryable?: unknown; message?: unknown; provider?: unknown };
  return (
    typeof candidate.code === 'string' &&
    typeof candidate.retryable === 'boolean' &&
    typeof candidate.message === 'string' &&
    typeof candidate.provider === 'string'
  );
}

/**
 * Shared machinery for every provider: timeout, retry with jittered
 * exponential backoff, optional rate limiting, error normalization, health,
 * and metrics. Subclasses supply the id, capabilities, and the actual call.
 */
export abstract class ProviderBase implements Provider {
  abstract readonly id: ProviderId;
  abstract readonly capabilities: readonly ProviderCapability[];

  protected readonly timeoutMs: number;
  protected readonly maxAttempts: number;
  protected readonly baseBackoffMs: number;
  protected readonly maxRps: number;
  protected readonly fetchImpl: HttpFetch;

  private calls = 0;
  private failures = 0;
  private retries = 0;
  private totalLatencyMs = 0;
  private lastFailure: ProviderFailure | undefined;
  private lastRateReset = Date.now();
  private rateTokens = 0;

  constructor(options: ProviderOptions = {}) {
    this.timeoutMs = options.timeoutMs ?? 30_000;
    this.maxAttempts = options.maxAttempts ?? 3;
    this.baseBackoffMs = options.baseBackoffMs ?? 500;
    this.maxRps = options.maxRps ?? 0;
    this.fetchImpl = options.fetchImpl ?? ((input, init) => fetch(input, init));
  }

  /** Default health: report healthy when no failure was recorded recently. */
  async health(): Promise<ProviderHealth> {
    return {
      healthy: this.lastFailure === undefined,
      provider: this.id,
      checkedAt: new Date().toISOString(),
      detail: this.lastFailure ? `last failure: ${this.lastFailure.code}` : 'ok',
    };
  }

  metrics(): ProviderMetrics {
    return {
      calls: this.calls,
      failures: this.failures,
      retries: this.retries,
      totalLatencyMs: this.totalLatencyMs,
      lastFailure: this.lastFailure,
    };
  }

  /** Rate limiting gate. Returns a promise that resolves when a token is free. */
  protected async acquireToken(): Promise<void> {
    if (this.maxRps <= 0) return;
    const now = Date.now();
    const elapsed = (now - this.lastRateReset) / 1000;
    this.rateTokens = Math.min(this.maxRps, this.rateTokens + elapsed * this.maxRps);
    this.lastRateReset = now;
    if (this.rateTokens >= 1) {
      this.rateTokens -= 1;
      return;
    }
    const waitMs = Math.ceil((1 - this.rateTokens) / this.maxRps * 1000);
    await new Promise((resolve) => setTimeout(resolve, waitMs));
    this.rateTokens = 0;
    this.lastRateReset = Date.now();
  }

  /**
   * Run a provider call with timeout, retry, and error normalization.
   * The operation receives an AbortSignal that fires at timeoutMs.
   * Retryable failures retry with exponential backoff plus jitter.
   */
  protected async run<T>(operation: (signal: AbortSignal) => Promise<T>): Promise<T> {
    await this.acquireToken();
    let attempt = 0;
    let lastFailure: ProviderFailure | undefined;
    const started = Date.now();

    while (attempt < this.maxAttempts) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.timeoutMs);
      try {
        const result = await operation(controller.signal);
        this.calls += 1;
        this.totalLatencyMs += Date.now() - started;
        return result;
      } catch (error) {
        lastFailure = isProviderFailure(error) ? error : failureFromError(this.id, error);
      } finally {
        clearTimeout(timer);
      }

      if (!lastFailure.retryable || attempt >= this.maxAttempts - 1) {
        break;
      }
      this.retries += 1;
      attempt += 1;
      const backoff = this.baseBackoffMs * 2 ** (attempt - 1);
      const jitter = backoff * (0.5 + Math.random() * 0.5);
      await new Promise((resolve) => setTimeout(resolve, jitter));
    }

    this.failures += 1;
    this.totalLatencyMs += Date.now() - started;
    this.lastFailure = lastFailure;
    throw lastFailure;
  }

  /** Convenience for HTTP GET with normalized error handling. */
  protected async getJson(url: string, headers?: Record<string, string>, signal?: AbortSignal): Promise<unknown> {
    const response = await this.fetchImpl(url, { headers, signal });
    const text = await response.text();
    if (!response.ok) {
      throw failureFromHttpStatus(this.id, response.status, text);
    }
    return JSON.parse(text) as unknown;
  }
}
