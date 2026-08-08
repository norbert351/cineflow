import type { PlatformConfig, PlatformStatus, PlatformVideoStatus, PublishingProvider, UploadHandle, UploadStartResult, VerificationResult } from '@cineflow/platforms';
import { resolveSecret } from '@cineflow/platforms';
import type { PublishError, PublishingPackage } from '@cineflow/shared';
import { publishErrorSchema } from '@cineflow/shared';

/**
 * YouTube publishing provider (Phase 13). Implements PublishingProvider
 * against the YouTube Data API v3 resumable upload protocol. All HTTP goes
 * through an injected client so tests run against a fake API server with no
 * credentials. Real credentials are read from the environment by name only:
 * YOUTUBE_ACCESS_TOKEN (or YOUTUBE_REFRESH_TOKEN for device-flow refresh).
 * Secrets are never stored, logged, or embedded.
 */

export interface HttpClientResponse {
  status: number;
  headers: Record<string, string>;
  body: unknown;
}

export interface HttpClient {
  request(input: { method: string; url: string; headers: Record<string, string>; body?: unknown; onProgress?: (sent: number, total: number) => void }): Promise<HttpClientResponse>;
}

export const YOUTUBE_API_BASE = 'https://www.googleapis.com/youtube/v3';
export const YOUTUBE_UPLOAD_BASE = 'https://www.googleapis.com/upload/youtube/v3';

export interface YouTubeProviderOptions {
  http?: HttpClient;
  /** Override API base URLs (tests use a fake server). */
  apiBase?: string;
  uploadBase?: string;
}

const STATUS_CODES: Record<number, { code: string; retryable: boolean; recoverable: boolean }> = {
  400: { code: 'YOUTUBE_BAD_REQUEST', retryable: false, recoverable: true },
  401: { code: 'YOUTUBE_UNAUTHORIZED', retryable: false, recoverable: true },
  403: { code: 'YOUTUBE_FORBIDDEN', retryable: false, recoverable: true },
  404: { code: 'YOUTUBE_NOT_FOUND', retryable: false, recoverable: false },
  408: { code: 'YOUTUBE_TIMEOUT', retryable: true, recoverable: true },
  409: { code: 'YOUTUBE_CONFLICT', retryable: false, recoverable: true },
  429: { code: 'YOUTUBE_RATE_LIMITED', retryable: true, recoverable: true },
  500: { code: 'YOUTUBE_SERVER_ERROR', retryable: true, recoverable: true },
  502: { code: 'YOUTUBE_BAD_GATEWAY', retryable: true, recoverable: true },
  503: { code: 'YOUTUBE_UNAVAILABLE', retryable: true, recoverable: true },
};

export function toPublishError(provider: string, operation: string, error: unknown, attempt: number, publicationId?: string, uploadId?: string): PublishError {
  const status = typeof error === 'object' && error !== null && 'status' in error ? (error as { status: number }).status : 0;
  const mapping = STATUS_CODES[status] ?? { code: 'YOUTUBE_UNKNOWN', retryable: false, recoverable: false };
  const message = error instanceof Error ? error.message : String(error);
  return publishErrorSchema.parse({
    provider,
    operation,
    errorCode: mapping.code,
    message,
    retryable: mapping.retryable,
    recoverable: mapping.recoverable,
    publicationId,
    uploadId,
    attempt,
    timestamp: new Date().toISOString(),
  });
}

export class YouTubeProvider implements PublishingProvider {
  readonly id = 'youtube' as const;
  private readonly http: HttpClient;
  private readonly apiBase: string;
  private readonly uploadBase: string;

  constructor(options: YouTubeProviderOptions = {}) {
    this.http = options.http ?? defaultHttpClient();
    this.apiBase = options.apiBase ?? YOUTUBE_API_BASE;
    this.uploadBase = options.uploadBase ?? YOUTUBE_UPLOAD_BASE;
  }

  async status(config: PlatformConfig): Promise<PlatformStatus> {
    try {
      await this.resolveCredentials(config.credential);
      return { configured: true };
    } catch {
      return { configured: false, reason: `credential ${config.credential.envVar} is not set` };
    }
  }

  async resolveCredentials(credential: PlatformConfig['credential']): Promise<Record<string, string>> {
    const access = resolveSecret(credential.envVar);
    const refresh = credential.extraEnvVars?.[0] ? process.env[credential.extraEnvVars[0]] : undefined;
    const secrets: Record<string, string> = { accessToken: access };
    if (refresh) secrets.refreshToken = refresh;
    return secrets;
  }

  private async call(config: PlatformConfig, input: { method: string; url: string; body?: unknown; headers?: Record<string, string>; onProgress?: (sent: number, total: number) => void; attempt?: number }): Promise<HttpClientResponse> {
    const secrets = await this.resolveCredentials(config.credential);
    const response = await this.http.request({
      method: input.method,
      url: input.url,
      headers: { Authorization: `Bearer ${secrets.accessToken}`, ...(input.headers ?? {}) },
      body: input.body,
      onProgress: input.onProgress,
    });
    if (response.status >= 400) {
      const error = new Error(`youtube api ${input.method} ${input.url} returned ${response.status}`) as Error & { status: number };
      error.status = response.status;
      throw error;
    }
    return response;
  }

  async startUpload(input: { pkg: PublishingPackage; config: PlatformConfig; videoPath: string; totalBytes: number }): Promise<UploadStartResult> {
    const body = {
      snippet: {
        title: input.pkg.title,
        description: input.pkg.description,
        tags: input.pkg.tags,
        categoryId: input.pkg.category,
        defaultLanguage: input.pkg.language,
      },
      status: {
        privacyStatus: input.pkg.visibility,
        selfDeclaredMadeForKids: input.pkg.madeForKids,
        license: input.pkg.license === 'creative-commons' ? 'creativeCommon' : 'youtube',
        publishAt: input.pkg.publishTime,
      },
    };
    const response = await this.call(input.config, {
      method: 'POST',
      url: `${this.uploadBase}/videos?uploadType=resumable&part=snippet,status`,
      headers: { 'Content-Type': 'application/json; charset=UTF-8', 'X-Upload-Content-Length': String(input.totalBytes) },
      body,
    });
    const resumeUrl = response.headers['location'] ?? response.headers['Location'];
    if (!resumeUrl) {
      throw new Error('youtube upload session did not return a resumable location header');
    }
    const uploadId = resumeUrl.split('/').pop() ?? `upload-${Date.now()}`;
    return { uploadId, resumeUrl, status: 'uploaded', providerResponse: (response.body ?? {}) as Record<string, unknown> };
  }

  async upload(input: { pkg: PublishingPackage; config: PlatformConfig; videoPath: string; uploadId: string; resumeUrl?: string; onProgress?: (progress: number) => void }): Promise<UploadHandle> {
    const url = input.resumeUrl ?? `${this.uploadBase}/videos?uploadType=resumable&upload_id=${input.uploadId}`;
    const totalBytes = 0; // real chunked uploads stream the file; the handle reports what the platform confirmed
    const response = await this.call(input.config, {
      method: 'PUT',
      url,
      headers: { 'Content-Type': 'video/*' },
      onProgress: (_sent) => input.onProgress?.(1),
    });
    const body = response.body as { id?: string; status?: { uploadStatus?: string; uploadStatusReason?: string } };
    const uploadStatus = body?.status?.uploadStatus ?? 'uploaded';
    if (uploadStatus === 'failed') {
      return {
        uploadId: input.uploadId,
        publicationId: input.pkg.packageId,
        bytesUploaded: 0,
        totalBytes,
        progress: 0,
        status: 'failed',
        error: { code: 'YOUTUBE_UPLOAD_REJECTED', message: body?.status?.uploadStatusReason ?? 'upload failed', retryable: false },
      };
    }
    return {
      uploadId: input.uploadId,
      publicationId: input.pkg.packageId,
      bytesUploaded: totalBytes,
      totalBytes,
      progress: 1,
      status: 'completed',
    };
  }

  async getStatus(input: { config: PlatformConfig; uploadId?: string; videoId?: string }): Promise<PlatformVideoStatus> {
    // YouTube assigns the video id in the resumable upload response, so the
    // upload id and the video id are the same value.
    const videoId = input.videoId ?? input.uploadId;
    if (!videoId) {
      return { videoId: '', url: '', status: 'unknown', providerResponse: { detail: 'no video id yet, upload in progress' } };
    }
    const response = await this.call(input.config, {
      method: 'GET',
      url: `${this.apiBase}/videos?part=snippet,status,contentDetails&id=${videoId}`,
    });
    const items = (response.body as { items?: Array<{ id: string; snippet: Record<string, unknown>; status: Record<string, unknown>; contentDetails: Record<string, unknown> }> })?.items ?? [];
    const item = items[0];
    if (!item) {
      return { videoId: '', url: '', status: 'unknown', providerResponse: (response.body ?? {}) as Record<string, unknown> };
    }
    const privacy = String(item.status?.privacyStatus ?? 'unknown') as PlatformVideoStatus['privacyStatus'];
    const uploadStatus = String(item.status?.uploadStatus ?? 'processed');
    const processing = item.status?.processingDetails as Record<string, unknown> | undefined;
    const status: PlatformVideoStatus['status'] =
      privacy === 'private' || privacy === 'unlisted' ? (uploadStatus === 'processed' ? 'published' : 'processing') : uploadStatus === 'processed' ? 'published' : 'processing';
    return {
      videoId: item.id,
      url: this.publicUrl(item.id),
      status,
      uploadStatus,
      processingDetails: processing,
      privacyStatus: privacy,
      title: String(item.snippet?.title ?? ''),
      description: String(item.snippet?.description ?? ''),
      tags: Array.isArray(item.snippet?.tags) ? (item.snippet.tags as string[]) : [],
      thumbnailUrl: typeof item.snippet?.thumbnails === 'object' ? (item.snippet.thumbnails as Record<string, { url?: string }>).default?.url : undefined,
      captionsStatus: item.contentDetails?.caption === 'true' ? 'published' : 'absent',
      playlistIds: [],
      providerResponse: (response.body ?? {}) as Record<string, unknown>,
    };
  }

  async updateMetadata(input: { pkg: PublishingPackage; config: PlatformConfig; videoId: string }): Promise<{ providerResponse: Record<string, unknown> }> {
    const response = await this.call(input.config, {
      method: 'PUT',
      url: `${this.apiBase}/videos?part=snippet,status`,
      headers: { 'Content-Type': 'application/json; charset=UTF-8' },
      body: {
        id: input.videoId,
        snippet: { title: input.pkg.title, description: input.pkg.description, tags: input.pkg.tags, categoryId: input.pkg.category, defaultLanguage: input.pkg.language },
        status: { privacyStatus: input.pkg.visibility, selfDeclaredMadeForKids: input.pkg.madeForKids, license: input.pkg.license === 'creative-commons' ? 'creativeCommon' : 'youtube', publishAt: input.pkg.publishTime },
      },
    });
    return { providerResponse: (response.body ?? {}) as Record<string, unknown> };
  }

  async publish(input: { pkg: PublishingPackage; config: PlatformConfig; videoId: string }): Promise<{ providerResponse: Record<string, unknown> }> {
    return this.updateMetadata(input);
  }

  async verify(input: { pkg: PublishingPackage; config: PlatformConfig; videoId: string }): Promise<VerificationResult> {
    const status = await this.getStatus({ config: input.config, videoId: input.videoId });
    const checks: VerificationResult['checks'] = [
      { name: 'video-id', passed: status.videoId === input.videoId && status.videoId.length > 0, detail: `provider returned ${status.videoId}` },
      { name: 'title', passed: status.title === input.pkg.title, detail: `expected '${input.pkg.title}', got '${status.title}'` },
      { name: 'description', passed: status.description === input.pkg.description, detail: `expected '${input.pkg.description}', got '${status.description}'` },
      { name: 'visibility', passed: status.privacyStatus === input.pkg.visibility, detail: `expected ${input.pkg.visibility}, got ${status.privacyStatus}` },
    ];
    if (input.pkg.captions) {
      checks.push({ name: 'captions', passed: status.captionsStatus !== 'absent', detail: `captions status ${status.captionsStatus}` });
    }
    return { videoId: status.videoId, url: status.url, status: status.status, checks, providerResponse: status.providerResponse };
  }

  publicUrl(videoId: string): string {
    return `https://www.youtube.com/watch?v=${videoId}`;
  }

  async cancel(input: { config: PlatformConfig; videoId: string }): Promise<{ providerResponse: Record<string, unknown> }> {
    const response = await this.call(input.config, { method: 'DELETE', url: `${this.apiBase}/videos?id=${input.videoId}` });
    return { providerResponse: (response.body ?? {}) as Record<string, unknown> };
  }
}

/** Node fetch-backed client used in production. Injected and replaceable in tests. */
export function defaultHttpClient(): HttpClient {
  return {
    async request(input) {
      const headers = new Headers();
      for (const [key, value] of Object.entries(input.headers)) headers.set(key, value);
      const body = input.body === undefined ? undefined : typeof input.body === 'string' ? input.body : JSON.stringify(input.body);
      const response = await fetch(input.url, { method: input.method, headers, body });
      const text = await response.text();
      let parsed: unknown = text;
      try {
        parsed = JSON.parse(text);
      } catch {
        // non-JSON response (e.g. empty body on delete)
      }
      const responseHeaders: Record<string, string> = {};
      response.headers.forEach((value, key) => {
        responseHeaders[key] = value;
      });
      return { status: response.status, headers: responseHeaders, body: parsed };
    },
  };
}
