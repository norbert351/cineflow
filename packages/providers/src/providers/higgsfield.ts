import type { MediaItem } from '@cineflow/shared';
import { ProviderBase } from '../base.js';
import { failureFromHttpStatus } from '../errors.js';
import type {
  ImageGenProvider, ImageGenRequest, VideoGenProvider, VideoGenRequest, VideoGenerationJob,
} from '../families.js';
import type { ProviderOptions } from '../types.js';

export interface HiggsfieldConfig {
  apiKey: string;
  baseUrl?: string;
  imageModel?: string;
  imageEditModel?: string;
  videoModel?: string;
  imageResolution?: '1k' | '1.5k' | '2k';
  videoResolution?: '480P' | '768P';
  pollIntervalMs?: number;
  maxPollAttempts?: number;
}

type JsonRecord = Record<string, unknown>;

const IMAGE_MODELS = {
  seedream50: {
    text: 'bytedance/seedream/v5.0/pro/text-to-image',
    edit: 'bytedance/seedream/v5.0/pro/edit',
    priceUsd: { '1k': 0.054, '1.5k': 0.054, '2k': 0.108 },
  },
  soul2: {
    text: 'higgsfield-ai/soul/v2/image-to-image',
    edit: 'higgsfield-ai/soul/v2/image-to-image',
    priceUsd: { '720p': 0.003, '1080p': 0.003 },
  },
} as const;

const VIDEO_MODELS = {
  minimaxH3Lite: {
    text: 'minimax/h3-lite/text-to-video',
    image: 'minimax/h3-lite/image-to-video',
    reference: 'minimax/h3-lite/reference-to-video',
    rateUsdPerSecond: { '480P': 0.025, '768P': 0.04 },
    minSeconds: 4,
    maxSeconds: 15,
  },
  wan30: {
    text: 'alibaba/wan-3.0/text-to-video',
    image: 'alibaba/wan-3.0/image-to-video',
    reference: 'alibaba/wan-3.0/reference-to-video',
    rateUsdPerSecond: { '480P': 0.038, '768P': 0.038 },
    minSeconds: 2,
    maxSeconds: 30,
  },
} as const;

interface HiggsfieldSubmission extends JsonRecord {
  request_id?: string;
  id?: string;
  status?: string;
  status_url?: string;
  cancel_url?: string;
  response_url?: string;
  images?: Array<{ url?: string; width?: number; height?: number; content_type?: string }>;
  videos?: Array<{ url?: string; width?: number; height?: number; content_type?: string; duration?: number }>;
  video?: { url?: string; width?: number; height?: number; content_type?: string; duration?: number };
  error?: string | { message?: string; code?: string };
}

function ratio(value: ImageGenRequest['aspectRatio'] | VideoGenRequest['aspectRatio']): string {
  if (value === 'portrait') return '9:16';
  if (value === 'square') return '1:1';
  return '16:9';
}

function normalizeStatus(value: unknown): VideoGenerationJob['status'] {
  const status = String(value ?? '').toLowerCase();
  if (['completed', 'complete', 'succeeded', 'success'].includes(status)) return 'succeeded';
  if (['failed', 'error', 'rejected'].includes(status)) return 'failed';
  if (['cancelled', 'canceled'].includes(status)) return 'cancelled';
  if (['in_progress', 'processing', 'running'].includes(status)) return 'running';
  return 'queued';
}

function outputVideo(body: HiggsfieldSubmission) {
  return body.videos?.[0] ?? body.video ?? undefined;
}

/**
 * Server-side Higgsfield adapter. It implements image generation and
 * asynchronous video jobs behind CINEFLOW's provider contracts.
 * Credentials must never be sent to browser clients or MCP tool responses.
 */
export class HiggsfieldProvider extends ProviderBase implements ImageGenProvider, VideoGenProvider {
  readonly id = 'higgsfield' as const;
  readonly capabilities = ['image-generation', 'video-generation'] as const;

  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly imageModel: string;
  private readonly imageEditModel: string;
  private readonly videoModel: string;
  private readonly imageResolution: string;
  private readonly videoResolution: string;
  private readonly pollIntervalMs: number;
  private readonly maxPollAttempts: number;

  constructor(config: HiggsfieldConfig, options: ProviderOptions = {}) {
    super(options);
    this.apiKey = config.apiKey;
    this.baseUrl = (config.baseUrl ?? 'https://api.higgsfield.ai').replace(/\/$/, '');
    this.imageModel = config.imageModel ?? IMAGE_MODELS.seedream50.text;
    this.imageEditModel = config.imageEditModel ?? IMAGE_MODELS.seedream50.edit;
    this.videoModel = config.videoModel ?? VIDEO_MODELS.minimaxH3Lite.text;
    this.imageResolution = config.imageResolution ?? '1k';
    this.videoResolution = config.videoResolution ?? '480P';
    this.pollIntervalMs = config.pollIntervalMs ?? 2500;
    this.maxPollAttempts = config.maxPollAttempts ?? 120;
  }

  private headers(): Record<string, string> {
    return { authorization: `Key ${this.apiKey}`, 'content-type': 'application/json' };
  }

  private async submitModel(model: string, input: JsonRecord, signal: AbortSignal): Promise<HiggsfieldSubmission> {
    const response = await this.fetchImpl(`${this.baseUrl}/${model}`, {
      method: 'POST', headers: this.headers(), body: JSON.stringify(input), signal,
    });
    const raw = await response.text();
    if (!response.ok) throw failureFromHttpStatus(this.id, response.status, raw);
    const body = JSON.parse(raw) as HiggsfieldSubmission;
    if (!body.request_id && !body.id && !body.status_url && !body.images?.length && !outputVideo(body)) {
      throw failureFromHttpStatus(this.id, 502, 'Higgsfield response did not include a job id or media output');
    }
    return body;
  }

  async generate(request: ImageGenRequest): Promise<MediaItem> {
    const hasReferences = Boolean(request.referenceImageUrls?.length);
    const model = hasReferences ? this.imageEditModel : this.imageModel;
    const input: JsonRecord = {
      prompt: request.negativePrompt?.trim()
        ? `${request.prompt}\\nAvoid these elements: ${request.negativePrompt.trim()}`
        : request.prompt,
      resolution: request.resolution ?? this.imageResolution,
      aspect_ratio: ratio(request.aspectRatio),
    };
    if (hasReferences) input.image_urls = request.referenceImageUrls;
    const submitted = await this.run((signal) => this.submitModel(model, input, signal));
    let body = submitted;
    if (!body.images?.[0]?.url) {
      if (!body.status_url) throw failureFromHttpStatus(this.id, 502, 'Higgsfield image response missing status_url');
      body = await this.waitForImage(body.status_url);
    }
    const image = body.images?.[0];
    if (!image?.url) throw failureFromHttpStatus(this.id, 502, 'Higgsfield image job completed without an image URL');
    return {
      provider: this.id,
      providerItemId: String(submitted.request_id ?? submitted.id ?? image.url),
      kind: 'image',
      url: image.url,
      downloadUrl: image.url,
      license: 'standard',
      width: image.width,
      height: image.height,
      mimeType: image.content_type ?? 'image/png',
      tags: request.prompt.split(/\\s+/).filter(Boolean).slice(0, 8),
      score: 7,
    };
  }

  private async waitForImage(statusUrl: string): Promise<HiggsfieldSubmission> {
    for (let attempt = 0; attempt < this.maxPollAttempts; attempt += 1) {
      const response = await this.run((signal) => this.fetchImpl(statusUrl, { headers: this.headers(), signal }));
      const raw = await response.text();
      if (!response.ok) throw failureFromHttpStatus(this.id, response.status, raw);
      const body = JSON.parse(raw) as HiggsfieldSubmission;
      const status = normalizeStatus(body.status);
      if (status === 'failed') throw failureFromHttpStatus(this.id, 502, String(body.error ?? 'Higgsfield image generation failed'));
      if (status === 'succeeded' || body.images?.[0]?.url) {
        if (body.images?.[0]?.url) return body;
        if (body.response_url) {
          const result = await this.run((signal) => this.fetchImpl(body.response_url!, { headers: this.headers(), signal }));
          const resultText = await result.text();
          if (!result.ok) throw failureFromHttpStatus(this.id, result.status, resultText);
          return JSON.parse(resultText) as HiggsfieldSubmission;
        }
        return body;
      }
      await new Promise((resolve) => setTimeout(resolve, this.pollIntervalMs));
    }
    throw failureFromHttpStatus(this.id, 504, 'Higgsfield image generation polling timed out');
  }

  async submit(request: VideoGenRequest): Promise<VideoGenerationJob> {
    const model = request.model ?? this.videoModel;
    const known = Object.values(VIDEO_MODELS).find((entry) =>
      [entry.text, entry.image, entry.reference].includes(model as never),
    );
    if (!known) throw new Error(`unsupported Higgsfield video model endpoint: ${model}`);
    if (request.durationSeconds < known.minSeconds || request.durationSeconds > known.maxSeconds) {
      throw new Error(`durationSeconds must be between ${known.minSeconds} and ${known.maxSeconds} for ${model}`);
    }
    if (request.mode === 'image-to-video' && !request.referenceImageUrls?.length) {
      throw new Error('image-to-video requires at least one referenceImageUrl');
    }
    if (request.mode === 'reference-to-video' && !request.referenceImageUrls?.length) {
      throw new Error('reference-to-video requires at least one referenceImageUrl');
    }
    const endpoint = request.mode === 'text-to-video' ? known.text
      : request.mode === 'image-to-video' ? known.image : known.reference;
    const input: JsonRecord = {
      prompt: request.prompt,
      duration: request.durationSeconds,
      resolution: model.startsWith('alibaba/wan-3.0/')
        ? (request.resolution ?? this.videoResolution).toLowerCase()
        : request.resolution ?? this.videoResolution,
      aspect_ratio: ratio(request.aspectRatio),
    };
    if (request.referenceImageUrls?.length) {
      if (request.mode === 'image-to-video') input.image_url = request.referenceImageUrls[0];
      else input.image_urls = request.referenceImageUrls;
    }
    if (request.endFrameUrl) input.last_frame_url = request.endFrameUrl;
    const submitted = await this.run((signal) => this.submitModel(endpoint, input, signal));
    const jobId = String(submitted.request_id ?? submitted.id ?? '');
    if (!jobId && !outputVideo(submitted)?.url) throw failureFromHttpStatus(this.id, 502, 'Higgsfield video response missing request id');
    const video = outputVideo(submitted);
    return {
      providerJobId: jobId || String(video?.url),
      provider: this.id,
      status: video?.url ? 'succeeded' : normalizeStatus(submitted.status),
      statusUrl: submitted.status_url,
      cancelUrl: submitted.cancel_url,
      outputUrl: video?.url,
      durationMs: video?.duration ? Math.round(video.duration * 1000) : request.durationSeconds * 1000,
      width: video?.width,
      height: video?.height,
      mimeType: video?.content_type ?? 'video/mp4',
      estimatedCostUsd: request.durationSeconds * (known.rateUsdPerSecond[(request.resolution ?? this.videoResolution).toUpperCase() as '480P' | '768P'] ?? 0.04),
    };
  }

  async getJob(job: Pick<VideoGenerationJob, 'providerJobId' | 'statusUrl'>): Promise<VideoGenerationJob> {
    if (!job.statusUrl) throw new Error('Higgsfield job statusUrl is required for polling');
    return this.run(async (signal) => {
      const response = await this.fetchImpl(job.statusUrl!, { headers: this.headers(), signal });
      const raw = await response.text();
      if (!response.ok) throw failureFromHttpStatus(this.id, response.status, raw);
      const body = JSON.parse(raw) as HiggsfieldSubmission;
      const video = outputVideo(body);
      const status = normalizeStatus(body.status);
      return {
        providerJobId: String(body.request_id ?? body.id ?? job.providerJobId),
        provider: this.id,
        status,
        statusUrl: body.status_url ?? job.statusUrl,
        cancelUrl: body.cancel_url,
        outputUrl: video?.url,
        thumbnailUrl: undefined,
        durationMs: video?.duration ? Math.round(video.duration * 1000) : undefined,
        width: video?.width,
        height: video?.height,
        mimeType: video?.content_type ?? 'video/mp4',
        error: status === 'failed' ? {
          code: 'GENERATION_FAILED',
          message: typeof body.error === 'string' ? body.error : body.error?.message ?? 'Higgsfield generation failed',
          retryable: false,
        } : undefined,
      };
    });
  }

  async cancel(job: Pick<VideoGenerationJob, 'providerJobId' | 'cancelUrl'>): Promise<void> {
    if (!job.cancelUrl) throw new Error('Higgsfield job does not expose a cancellation URL');
    await this.run(async (signal) => {
      const response = await this.fetchImpl(job.cancelUrl!, { method: 'POST', headers: this.headers(), signal });
      if (!response.ok) throw failureFromHttpStatus(this.id, response.status, await response.text());
    });
  }
}

export const HIGGSFIELD_MODEL_CATALOG = {
  images: [
    { id: IMAGE_MODELS.seedream50.text, capability: 'text-to-image', startingPriceUsd: 0.054, unit: 'image' },
    { id: IMAGE_MODELS.seedream50.edit, capability: 'image-edit', startingPriceUsd: 0.054, unit: 'image' },
    { id: IMAGE_MODELS.soul2.text, capability: 'image-to-image', startingPriceUsd: 0.003, unit: 'image' },
  ],
  videos: [
    { id: VIDEO_MODELS.minimaxH3Lite.text, capability: 'text-to-video', startingPriceUsd: 0.025, unit: 'second' },
    { id: VIDEO_MODELS.minimaxH3Lite.image, capability: 'image-to-video', startingPriceUsd: 0.025, unit: 'second' },
    { id: VIDEO_MODELS.minimaxH3Lite.reference, capability: 'reference-to-video', startingPriceUsd: 0.025, unit: 'second' },
    { id: VIDEO_MODELS.wan30.text, capability: 'text-to-video', startingPriceUsd: 0.038, unit: 'second' },
  ],
} as const;
