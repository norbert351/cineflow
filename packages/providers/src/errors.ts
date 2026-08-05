import type { ProviderFailure, ProviderId } from '@cineflow/shared';

/**
 * Maps thrown errors and HTTP responses to the normalized failure contract.
 * Providers never throw raw SDK errors; every failure becomes a
 * ProviderFailure with a stable code, retryability, and a suggested action.
 */

export function failure(provider: ProviderId, code: string, message: string, retryable: boolean, suggestedAction: string): ProviderFailure {
  return { provider, code, message, retryable, suggestedAction };
}

export function timeoutFailure(provider: ProviderId): ProviderFailure {
  return failure(provider, 'timeout', 'request timed out', true, 'retry with backoff');
}

export function networkFailure(provider: ProviderId, message: string): ProviderFailure {
  return failure(provider, 'network', message, true, 'check connectivity and retry');
}

export function authFailure(provider: ProviderId, message: string): ProviderFailure {
  return failure(provider, 'auth', message, false, 'rotate the provider credential');
}

export function quotaFailure(provider: ProviderId, message: string): ProviderFailure {
  return failure(provider, 'quota', message, true, 'wait for quota reset or raise the budget');
}

export function rateLimitFailure(provider: ProviderId, message: string): ProviderFailure {
  return failure(provider, 'rate_limited', message, true, 'back off and retry');
}

export function serverFailure(provider: ProviderId, message: string): ProviderFailure {
  return failure(provider, 'server', message, true, 'retry with backoff');
}

export function notFoundFailure(provider: ProviderId, message: string): ProviderFailure {
  return failure(provider, 'not_found', message, false, 'change the request parameters');
}

export function invalidResponseFailure(provider: ProviderId, message: string): ProviderFailure {
  return failure(provider, 'invalid_response', message, false, 'report the provider response shape');
}

export function contentPolicyFailure(provider: ProviderId, message: string): ProviderFailure {
  return failure(provider, 'content_policy', message, false, 'change the prompt or query');
}

/** Classify an HTTP status into a normalized failure. */
export function failureFromHttpStatus(provider: ProviderId, status: number, body: string): ProviderFailure {
  switch (status) {
    case 401:
    case 403:
      return authFailure(provider, `http ${status}: ${body.slice(0, 200)}`);
    case 404:
      return notFoundFailure(provider, `http ${status}: ${body.slice(0, 200)}`);
    case 408:
    case 504:
      return timeoutFailure(provider);
    case 429:
      return rateLimitFailure(provider, `http ${status}: ${body.slice(0, 200)}`);
    case 402:
    case 507:
      return quotaFailure(provider, `http ${status}: ${body.slice(0, 200)}`);
    default:
      return status >= 500
        ? serverFailure(provider, `http ${status}: ${body.slice(0, 200)}`)
        : failure(provider, 'bad_request', `http ${status}: ${body.slice(0, 200)}`, false, 'fix the request parameters');
  }
}

/** Classify an arbitrary thrown error (SDK error, abort, network). */
export function failureFromError(provider: ProviderId, error: unknown): ProviderFailure {
  if (error instanceof Error) {
    if (error.name === 'AbortError') return timeoutFailure(provider);
    const cause = (error as { cause?: unknown }).cause;
    const code = (error as { code?: string }).code;
    if (code === 'ENOTFOUND' || code === 'ECONNREFUSED' || code === 'ECONNRESET' || code === 'ETIMEDOUT') {
      return networkFailure(provider, error.message);
    }
    if (cause !== undefined && cause instanceof Error) {
      return failureFromError(provider, cause);
    }
    return failure(provider, 'unknown', error.message, false, 'inspect the provider error');
  }
  return failure(provider, 'unknown', String(error), false, 'inspect the provider error');
}
