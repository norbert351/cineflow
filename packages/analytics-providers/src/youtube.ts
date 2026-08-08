import { performanceSnapshotSchema, type MetricsWindow, type PerformanceSnapshot } from '@cineflow/shared';
import { resolveSecret, type AnalyticsCredential, type AnalyticsFetchResult, type AnalyticsProvider, type AnalyticsProviderStatus } from './provider.js';

/**
 * YouTube Analytics provider (Phase 14). Talks to the real YouTube Analytics
 * API through an injected HTTP client so tests run against a fake server.
 * Credentials come from YOUTUBE_ACCESS_TOKEN at call time; the token is
 * never stored, logged, or included in provider responses.
 */

export interface HttpClientResponse {
  status: number;
  headers: Record<string, string>;
  body: unknown;
}

export interface HttpClient {
  request(input: { method: string; url: string; headers: Record<string, string>; body?: unknown }): Promise<HttpClientResponse>;
}

export interface YouTubeAnalyticsOptions {
  apiBase?: string;
  /** Injected HTTP client; defaults to global fetch. */
  http?: HttpClient;
}

const WINDOW_DAYS: Record<MetricsWindow, number | undefined> = {
  '24h': 1,
  '48h': 2,
  '7d': 7,
  '28d': 28,
  '90d': 90,
  lifetime: undefined,
};

export class YouTubeAnalyticsProvider implements AnalyticsProvider {
  readonly id = 'youtube-analytics';
  readonly platform = 'youtube';
  private readonly apiBase: string;
  private readonly http: HttpClient;

  constructor(options: YouTubeAnalyticsOptions = {}) {
    this.apiBase = options.apiBase ?? 'https://youtubeanalytics.googleapis.com/v2';
    this.http = options.http ?? defaultHttpClient();
  }

  async status(credential: AnalyticsCredential): Promise<AnalyticsProviderStatus> {
    try {
      resolveSecret(credential.envVar);
      return { configured: true };
    } catch (error) {
      return { configured: false, reason: error instanceof Error ? error.message : String(error) };
    }
  }

  async fetch(input: { credential: AnalyticsCredential; videoId: string; channelId: string; window: MetricsWindow; capturedAt?: string }): Promise<AnalyticsFetchResult> {
    const token = resolveSecret(input.credential.envVar);
    const days = WINDOW_DAYS[input.window];
    const endDate = new Date();
    const startDate = days === undefined ? new Date(0) : new Date(endDate.getTime() - days * 86_400_000);
    const params = new URLSearchParams({
      ids: `channel==${input.channelId}`,
      metrics: 'views,estimatedMinutesWatched,averageViewDuration,averageViewPercentage,likes,comments,shares,subscribersGained,subscribersLost,impressions,impressionsCtr,audienceWatchRatio,relativeRetentionPerformance',
      filters: `video==${input.videoId}`,
      startDate: toYmd(startDate),
      endDate: toYmd(endDate),
      dimensions: 'day',
      sort: 'day',
    });
    const response = await this.http.request({
      method: 'GET',
      url: `${this.apiBase}/reports?${params.toString()}`,
      headers: { Authorization: `Bearer ${token}` },
    });
    if (response.status !== 200) {
      throw apiError(response.status, `youtube analytics reports returned ${response.status}`);
    }
    const body = response.body as {
      rows?: Array<Array<string | number>>;
      columnHeaders?: Array<{ name: string; dataType: string }>;
    };
    const columns = (body.columnHeaders ?? []).map((header) => header.name);
    const rows = body.rows ?? [];
    const snapshot = aggregateRows(input, columns, rows, response.body);
    return { snapshot, providerResponse: { videoId: input.videoId, window: input.window, rows: rows.length } };
  }
}

function aggregateRows(
  input: { videoId: string; channelId: string; window: MetricsWindow; capturedAt?: string },
  columns: string[],
  rows: Array<Array<string | number>>,
  _raw: unknown,
): PerformanceSnapshot {
  const metrics: Record<string, number> = {};
  const retentionPoints: Array<{ timeMs: number; value: number }> = [];
  const totals = new Map<string, number>();

  for (const row of rows) {
    for (let i = 0; i < columns.length; i += 1) {
      const name = columns[i] ?? '';
      const value = Number(row[i] ?? 0);
      if (name === 'audienceWatchRatio' && Number.isFinite(value)) {
        // audienceWatchRatio is the share watching at each point; approximate a curve.
        retentionPoints.push({ timeMs: retentionPoints.length * 1000, value: Math.min(100, value * 100) });
      } else if (Number.isFinite(value)) {
        totals.set(name, (totals.get(name) ?? 0) + value);
      }
    }
  }
  const nameToMetric: Record<string, string> = {
    views: 'views',
    estimatedMinutesWatched: 'watchTimeMs',
    averageViewDuration: 'averageViewDurationMs',
    averageViewPercentage: 'averagePercentageViewed',
    likes: 'likes',
    comments: 'comments',
    shares: 'shares',
    subscribersGained: 'subscribersGained',
    subscribersLost: 'subscribersLost',
    impressions: 'impressions',
    impressionsCtr: 'ctr',
  };
  for (const [name, value] of totals) {
    const metric = nameToMetric[name];
    if (metric) {
      metrics[metric] = name === 'watchTimeMs' ? value * 60_000 : name === 'ctr' ? value / 100 : value;
    }
  }
  const capturedAt = input.capturedAt ?? new Date().toISOString();
  const publishedAt = new Date().toISOString();
  return performanceSnapshotSchema.parse({
    schemaVersion: '1.0.0',
    snapshotId: `yt:${input.videoId}:${input.window}:${capturedAt}`,
    videoId: input.videoId,
    channelId: input.channelId,
    platform: 'youtube',
    publishedAt,
    window: input.window,
    metrics,
    trafficSources: [],
    retentionCurve: retentionPoints.length > 0 ? retentionPoints : [{ timeMs: 0, value: 100 }],
    capturedAt,
    source: 'youtube-analytics',
  });
}

function toYmd(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function apiError(status: number, message: string): Error & { status: number } {
  const error = new Error(message) as Error & { status: number };
  error.status = status;
  return error;
}

function defaultHttpClient(): HttpClient {
  return {
    async request(input) {
      const response = await fetch(input.url, {
        method: input.method,
        headers: input.headers,
        body: input.body === undefined ? undefined : JSON.stringify(input.body),
      });
      const body = await response.json().catch(() => ({}));
      const headers: Record<string, string> = {};
      response.headers.forEach((value, key) => {
        headers[key] = value;
      });
      return { status: response.status, headers, body };
    },
  };
}
