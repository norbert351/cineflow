import type { AnalyticsIdentity, PlatformId } from '@cineflow/shared';
import { analyticsIdentitySchema } from '@cineflow/shared';

/**
 * Analytics foundation (Phase 13). Records the basic publication identity:
 * platform, video id, URL, published timestamp, channel, title, thumbnail,
 * duration, status. The future analytics system consumes these records.
 * No advanced intelligence here by design.
 */

export interface AnalyticsProvider {
  readonly id: string;
  recordPublication(identity: AnalyticsIdentity): Promise<AnalyticsIdentity>;
  getPublication(platform: PlatformId, videoId: string): Promise<AnalyticsIdentity | undefined>;
}

export class InMemoryAnalyticsStore implements AnalyticsProvider {
  readonly id = 'in-memory';
  private readonly records = new Map<string, AnalyticsIdentity>();

  async recordPublication(identity: AnalyticsIdentity): Promise<AnalyticsIdentity> {
    const parsed = analyticsIdentitySchema.parse(identity);
    this.records.set(`${parsed.platform}:${parsed.videoId}`, parsed);
    return parsed;
  }

  async getPublication(platform: PlatformId, videoId: string): Promise<AnalyticsIdentity | undefined> {
    const record = this.records.get(`${platform}:${videoId}`);
    return record ? { ...record } : undefined;
  }
}

/** Build the analytics identity from a published artifact. */
export function analyticsIdentityFrom(input: {
  platform: PlatformId;
  videoId: string;
  url: string;
  publishedAt?: string;
  channel: string;
  title: string;
  thumbnailRef?: string;
  durationMs: number;
  state: AnalyticsIdentity['state'];
}): AnalyticsIdentity {
  return analyticsIdentitySchema.parse({
    schemaVersion: '1.0.0',
    platform: input.platform,
    videoId: input.videoId,
    url: input.url,
    publishedAt: input.publishedAt,
    channel: input.channel,
    title: input.title,
    thumbnailRef: input.thumbnailRef,
    durationMs: input.durationMs,
    state: input.state,
  });
}
