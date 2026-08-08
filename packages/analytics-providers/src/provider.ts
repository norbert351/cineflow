import type { MetricsWindow, PerformanceSnapshot } from '@cineflow/shared';

/**
 * Analytics provider interface (Phase 14). Provider-independent: any
 * platform (YouTube now, TikTok/Instagram/Facebook later) implements the same
 * contract. Credentials are env var references, resolved at call time, never
 * stored or logged.
 */

export interface AnalyticsCredential {
  envVar: string;
  label: string;
}

export interface AnalyticsProviderStatus {
  configured: boolean;
  reason?: string;
}

export interface AnalyticsFetchResult {
  snapshot: PerformanceSnapshot;
  /** Raw provider response for auditability, WITHOUT any credential material. */
  providerResponse: Record<string, unknown>;
}

export interface AnalyticsProvider {
  readonly id: string;
  readonly platform: string;
  status(credential: AnalyticsCredential): Promise<AnalyticsProviderStatus>;
  fetch(input: {
    credential: AnalyticsCredential;
    videoId: string;
    channelId: string;
    window: MetricsWindow;
    capturedAt?: string;
  }): Promise<AnalyticsFetchResult>;
}

export function resolveSecret(envVar: string): string {
  const value = process.env[envVar];
  if (!value || value.length === 0) {
    throw new Error(`credential ${envVar} is not set in the environment`);
  }
  return value;
}

/** Mock provider for fixtures and tests. No credentials required. */
export class MockAnalyticsProvider implements AnalyticsProvider {
  readonly id = 'mock';
  readonly platform = 'mock';

  constructor(
    private readonly snapshotFor: (input: { videoId: string; channelId: string; window: MetricsWindow }) => PerformanceSnapshot,
  ) {}

  async status(_credential: AnalyticsCredential): Promise<AnalyticsProviderStatus> {
    return { configured: true, reason: 'mock provider needs no credentials' };
  }

  async fetch(input: { credential: AnalyticsCredential; videoId: string; channelId: string; window: MetricsWindow; capturedAt?: string }): Promise<AnalyticsFetchResult> {
    const snapshot = this.snapshotFor(input);
    return {
      snapshot: {
        ...snapshot,
        videoId: input.videoId,
        channelId: input.channelId,
        window: input.window,
        capturedAt: input.capturedAt ?? snapshot.capturedAt,
      },
      providerResponse: { mocked: true, videoId: input.videoId, window: input.window },
    };
  }
}

/** A provider that always reports unconfigured: used until real credentials exist. */
export class UnconfiguredAnalyticsProvider implements AnalyticsProvider {
  readonly id = 'unconfigured';
  readonly platform = 'unconfigured';

  async status(credential: AnalyticsCredential): Promise<AnalyticsProviderStatus> {
    return { configured: false, reason: `credential ${credential.envVar} is not set` };
  }

  async fetch(_input: { credential: AnalyticsCredential; videoId: string; channelId: string; window: MetricsWindow }): Promise<AnalyticsFetchResult> {
    throw new Error('analytics provider is not configured; set the credential env var first');
  }
}
