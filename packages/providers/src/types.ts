import type { ProviderCapability, ProviderFailure, ProviderId } from '@cineflow/shared';

/** HTTP client shape so tests can inject a mock fetch. */
export interface HttpFetch {
  (input: string | URL | Request, init?: RequestInit): Promise<Response>;
}

export interface ProviderOptions {
  /** Per-call timeout in ms. Default 30s. */
  timeoutMs?: number;
  /** Max attempts including the first call. Default 3. */
  maxAttempts?: number;
  /** Base backoff in ms. Default 500. */
  baseBackoffMs?: number;
  /** Max requests per second. 0 disables rate limiting. */
  maxRps?: number;
  /** Injectable fetch for tests. Defaults to global fetch. */
  fetchImpl?: HttpFetch;
}

export interface ProviderHealth {
  healthy: boolean;
  provider: ProviderId;
  checkedAt: string;
  latencyMs?: number;
  detail?: string;
}

export interface ProviderMetrics {
  calls: number;
  failures: number;
  retries: number;
  totalLatencyMs: number;
  lastFailure?: ProviderFailure;
}

/**
 * Every provider implements this. Health is the only thing all providers
 * share; capability-specific behavior lives in the family interfaces below.
 */
export interface Provider {
  readonly id: ProviderId;
  readonly capabilities: readonly ProviderCapability[];
  health(): Promise<ProviderHealth>;
  metrics(): ProviderMetrics;
}
