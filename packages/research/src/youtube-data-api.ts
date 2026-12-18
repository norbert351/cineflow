import { z } from 'zod';

const youtubeSearchResponseSchema = z.object({
  items: z.array(z.object({
    id: z.object({ channelId: z.string().optional(), videoId: z.string().optional() }).optional(),
    snippet: z.object({
      title: z.string().optional(), description: z.string().optional(),
      channelId: z.string().optional(), channelTitle: z.string().optional(),
      publishedAt: z.string().optional(),
    }).optional(),
  })).default([]),
  nextPageToken: z.string().optional(),
});
const youtubeVideosResponseSchema = z.object({
  items: z.array(z.object({
    id: z.string(),
    snippet: z.object({
      title: z.string(), description: z.string().optional(), channelId: z.string(),
      channelTitle: z.string(), publishedAt: z.string().optional(), tags: z.array(z.string()).optional(), thumbnails: z.object({ default: z.object({ url: z.string().optional() }).optional(), medium: z.object({ url: z.string().optional() }).optional(), high: z.object({ url: z.string().optional() }).optional(), maxres: z.object({ url: z.string().optional() }).optional() }).optional(),
    }),
    statistics: z.object({
      viewCount: z.string().optional(), likeCount: z.string().optional(), commentCount: z.string().optional(),
    }).optional(),
    contentDetails: z.object({ duration: z.string().optional() }).optional(),
  })).default([]),
});
const youtubeCommentsResponseSchema = z.object({ items: z.array(z.object({ id: z.string(), snippet: z.object({ topLevelComment: z.object({ snippet: z.object({ textDisplay: z.string().optional(), textOriginal: z.string().optional(), likeCount: z.number().optional(), publishedAt: z.string().optional(), authorChannelId: z.object({ value: z.string().optional() }).optional(), authorDisplayName: z.string().optional() }) }) }) })).default([]), nextPageToken: z.string().optional() });
const youtubeChannelsResponseSchema = z.object({
  items: z.array(z.object({
    id: z.string(),
    snippet: z.object({ title: z.string(), description: z.string().optional(), customUrl: z.string().optional(), publishedAt: z.string().optional() }),
    statistics: z.object({ viewCount: z.string().optional(), subscriberCount: z.string().optional(), videoCount: z.string().optional() }).optional(),
  })).default([]),
});

export interface YouTubeVideoSnapshot {
  videoId: string; title: string; description: string; channelId: string; channelTitle: string;
  publishedAt?: string; viewCount?: number; likeCount?: number; commentCount?: number; duration?: string; tags: string[];
  url: string; collectedAt: string; thumbnailUrl?: string;
}
export interface YouTubeCommentSnapshot { commentId: string; videoId: string; text: string; likeCount: number; publishedAt?: string; authorChannelId?: string; authorDisplayName?: string; }
export interface YouTubeChannelSnapshot {
  channelId: string; title: string; description: string; customUrl?: string;
  publishedAt?: string; viewCount?: number; subscriberCount?: number; videoCount?: number;
  url: string; collectedAt: string;
}
export interface YouTubeSearchSnapshot { query: string; videoIds: string[]; channelIds: string[]; collectedAt: string; nextPageToken?: string; }
export interface YouTubeQuotaSnapshot { date: string; unitsUsed: number; dailyBudget: number; remaining: number; }
export class YouTubeDataApiError extends Error {
  constructor(message: string, readonly status?: number, readonly reason?: string) { super(message); this.name = 'YouTubeDataApiError'; }
}
type CacheEntry<T> = { expiresAt: number; value: T };

/** Official YouTube Data API v3 client. No HTML scraping and no private competitor metrics. */
export class YouTubeDataApi {
  private readonly cache = new Map<string, CacheEntry<unknown>>();
  private quotaDate: string;
  private quotaUsed = 0;
  private readonly budget: number;
  private readonly fetcher: typeof fetch;
  private readonly now: () => Date;

  constructor(private readonly options: { apiKey: string; dailyBudget?: number; cacheTtlMs?: number; fetcher?: typeof fetch; now?: () => Date }) {
    if (!options.apiKey.trim()) throw new Error('YOUTUBE_DATA_API_KEY is required.');
    this.budget = options.dailyBudget ?? 10_000;
    this.fetcher = options.fetcher ?? fetch;
    this.now = options.now ?? (() => new Date());
    this.quotaDate = this.now().toISOString().slice(0, 10);
  }

  quota(): YouTubeQuotaSnapshot {
    const date = this.now().toISOString().slice(0, 10);
    if (date !== this.quotaDate) { this.quotaDate = date; this.quotaUsed = 0; }
    return { date, unitsUsed: this.quotaUsed, dailyBudget: this.budget, remaining: Math.max(0, this.budget - this.quotaUsed) };
  }

  private async request<T>(resource: string, params: Record<string, string>, cost: number, schema: z.ZodType<T>, ttlMs = this.options.cacheTtlMs ?? 15 * 60_000): Promise<T> {
    const query = new URLSearchParams({ ...params, key: this.options.apiKey });
    const cacheKey = resource + '?' + new URLSearchParams(params).toString();
    const cached = this.cache.get(cacheKey) as CacheEntry<T> | undefined;
    if (cached && cached.expiresAt > this.now().getTime()) return structuredClone(cached.value);
    const quota = this.quota();
    if (quota.remaining < cost) throw new YouTubeDataApiError(`YouTube API quota guard: need ${cost} units, ${quota.remaining} remain today.`, 429, 'quota_guard');
    this.quotaUsed += cost;
    let response: Response;
    try {
      response = await this.fetcher(`https://www.googleapis.com/youtube/v3/${resource}?${query}`, { headers: { accept: 'application/json' } });
    } catch (error) {
      throw new YouTubeDataApiError(`YouTube API network error: ${error instanceof Error ? error.message : 'unknown error'}`);
    }
    const body = await response.json().catch(() => ({})) as unknown;
    if (!response.ok) {
      const reason = (body as { error?: { errors?: Array<{ reason?: string }>; message?: string } })?.error?.errors?.[0]?.reason;
      const message = (body as { error?: { message?: string } })?.error?.message ?? response.statusText;
      throw new YouTubeDataApiError(message, response.status, reason);
    }
    const parsed = schema.parse(body);
    this.cache.set(cacheKey, { value: parsed, expiresAt: this.now().getTime() + ttlMs });
    return parsed;
  }

  async searchVideos(query: string, options: { maxResults?: number; pageToken?: string; order?: 'relevance' | 'date' | 'viewCount'; publishedAfter?: string; channelId?: string } = {}): Promise<YouTubeSearchSnapshot> {
    const clean = query.trim();
    if (clean.length < 2) throw new Error('YouTube search query must contain at least two characters.');
    const params: Record<string, string> = { part: 'snippet', type: 'video', q: clean, maxResults: String(Math.max(1, Math.min(50, options.maxResults ?? 25))), order: options.order ?? 'relevance' };
    if (options.pageToken) params.pageToken = options.pageToken;
    if (options.publishedAfter) params.publishedAfter = options.publishedAfter;
    if (options.channelId) params.channelId = options.channelId;
    const result = await this.request('search', params, 100, youtubeSearchResponseSchema);
    return { query: clean, videoIds: result.items.flatMap(x => x.id?.videoId ? [x.id.videoId] : []), channelIds: [...new Set(result.items.flatMap(x => x.snippet?.channelId ? [x.snippet.channelId] : []))], collectedAt: this.now().toISOString(), nextPageToken: result.nextPageToken };
  }

  async getVideos(videoIds: string[]): Promise<YouTubeVideoSnapshot[]> {
    const ids = [...new Set(videoIds.map(x => x.trim()).filter(Boolean))];
    const output: YouTubeVideoSnapshot[] = [];
    for (let i = 0; i < ids.length; i += 50) {
      const batch = ids.slice(i, i + 50);
      if (!batch.length) continue;
      const result = await this.request('videos', { part: 'snippet,statistics,contentDetails', id: batch.join(',') }, 1, youtubeVideosResponseSchema);
      const collectedAt = this.now().toISOString();
      output.push(...result.items.map(item => ({
        videoId: item.id, title: item.snippet.title, description: item.snippet.description ?? '',
        channelId: item.snippet.channelId, channelTitle: item.snippet.channelTitle,
        ...(item.snippet.publishedAt ? { publishedAt: item.snippet.publishedAt } : {}),
        ...(item.statistics?.viewCount ? { viewCount: Number(item.statistics.viewCount) } : {}),
        ...(item.statistics?.likeCount ? { likeCount: Number(item.statistics.likeCount) } : {}),
        ...(item.statistics?.commentCount ? { commentCount: Number(item.statistics.commentCount) } : {}),
        ...(item.contentDetails?.duration ? { duration: item.contentDetails.duration } : {}),
        tags: item.snippet.tags ?? [], url: `https://www.youtube.com/watch?v=${item.id}`, collectedAt,
        ...((item.snippet.thumbnails?.maxres?.url ?? item.snippet.thumbnails?.high?.url ?? item.snippet.thumbnails?.medium?.url ?? item.snippet.thumbnails?.default?.url) ? { thumbnailUrl: item.snippet.thumbnails?.maxres?.url ?? item.snippet.thumbnails?.high?.url ?? item.snippet.thumbnails?.medium?.url ?? item.snippet.thumbnails?.default?.url } : {}),
      })));
    }
    return output;
  }

  async getComments(videoId: string, options: { maxResults?: number; pageToken?: string } = {}): Promise<{ videoId: string; comments: YouTubeCommentSnapshot[]; nextPageToken?: string; collectedAt: string }> {
    const id = videoId.trim();
    if (!id) throw new Error('A video ID is required to collect comments.');
    const params: Record<string, string> = { part: 'snippet', videoId: id, maxResults: String(Math.max(1, Math.min(100, options.maxResults ?? 100))), order: 'relevance', textFormat: 'plainText' };
    if (options.pageToken) params.pageToken = options.pageToken;
    const result = await this.request('commentThreads', params, 1, youtubeCommentsResponseSchema);
    return {
      videoId: id,
      comments: result.items.map(item => {
        const snippet = item.snippet.topLevelComment.snippet;
        return { commentId: item.id, videoId: id, text: snippet.textOriginal ?? snippet.textDisplay ?? '', likeCount: snippet.likeCount ?? 0, ...(snippet.publishedAt ? { publishedAt: snippet.publishedAt } : {}), ...(snippet.authorChannelId?.value ? { authorChannelId: snippet.authorChannelId.value } : {}), ...(snippet.authorDisplayName ? { authorDisplayName: snippet.authorDisplayName } : {}) };
      }),
      ...(result.nextPageToken ? { nextPageToken: result.nextPageToken } : {}),
      collectedAt: this.now().toISOString(),
    };
  }

  async getChannels(channelIds: string[]): Promise<YouTubeChannelSnapshot[]> {
    const ids = [...new Set(channelIds.map(x => x.trim()).filter(Boolean))];
    const output: YouTubeChannelSnapshot[] = [];
    for (let i = 0; i < ids.length; i += 50) {
      const result = await this.request('channels', { part: 'snippet,statistics', id: ids.slice(i, i + 50).join(',') }, 1, youtubeChannelsResponseSchema);
      const collectedAt = this.now().toISOString();
      output.push(...result.items.map(item => ({
        channelId: item.id, title: item.snippet.title, description: item.snippet.description ?? '',
        ...(item.snippet.customUrl ? { customUrl: item.snippet.customUrl } : {}),
        ...(item.snippet.publishedAt ? { publishedAt: item.snippet.publishedAt } : {}),
        ...(item.statistics?.viewCount ? { viewCount: Number(item.statistics.viewCount) } : {}),
        ...(item.statistics?.subscriberCount ? { subscriberCount: Number(item.statistics.subscriberCount) } : {}),
        ...(item.statistics?.videoCount ? { videoCount: Number(item.statistics.videoCount) } : {}),
        url: `https://www.youtube.com/channel/${item.id}`, collectedAt,
      })));
    }
    return output;
  }
}
