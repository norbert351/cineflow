import type { MediaItem } from '@cineflow/shared';
import { ProviderBase } from '../base.js';
import { failureFromHttpStatus } from '../errors.js';
import type { ImageGenProvider, ImageGenRequest, VideoGenProvider, VideoGenRequest, VideoGenerationJob } from '../families.js';
import type { ProviderOptions } from '../types.js';

export interface FalConfig {
  apiKey: string;
  model?: string;
  videoModel?: string;
}

interface FalImage {
  url?: string;
  width?: number;
  height?: number;
  content_type?: string;
}

interface FalResponse {
  request_id?: string;
  status?: string;
  status_url?: string;
  response_url?: string;
  images?: FalImage[];
  video?: { url?: string; content_type?: string; file_name?: string; file_size?: number };
  status?: string;
  status_url?: string;
  response_url?: string;
}

const SIZES = {
  landscape: { width: 1344, height: 768 },
  portrait: { width: 768, height: 1344 },
  square: { width: 1024, height: 1024 },
} as const;

/**
 * Fal AI image generation provider. Returns a MediaItem pointing at the
 * generated image url; download and storage happen in the media layer.
 */
export class FalProvider extends ProviderBase implements ImageGenProvider, VideoGenProvider {
  readonly id = 'fal' as const;
  readonly capabilities = ['image-generation', 'video-generation'] as const;

  private readonly apiKey: string;
  private readonly model: string;
  private readonly videoModel: string;

  constructor(config: FalConfig, options: ProviderOptions = {}) {
    super(options);
    this.apiKey = config.apiKey;
    this.model = config.model ?? 'fal-ai/flux/dev';
    this.videoModel = config.videoModel ?? 'minimax/h3-max-turbo/image-to-video';
  }

  /** Submit an asynchronous MiniMax image-to-video job through fal's queue API. */
  async submit(request: VideoGenRequest): Promise<VideoGenerationJob> {
    if (request.mode !== 'image-to-video' || !request.referenceImageUrls?.[0]) {
      throw new Error('fal MiniMax video currently requires image-to-video mode and one reference image URL');
    }
    const model = request.model ?? this.videoModel;
    if (!['minimax/h3-max-turbo/image-to-video', 'minimax/h3-max/image-to-video', 'fal-ai/minimax/video-01/image-to-video'].includes(model)) {
      throw new Error(`unsupported fal video model: ${model}`);
    }
    return this.run(async (signal) => {
      const response = await this.fetchImpl(`https://queue.fal.run/${model}`, {
        method: 'POST',
        headers: { authorization: `Key ${this.apiKey}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          prompt: request.prompt,
          image_url: request.referenceImageUrls![0],
          duration: request.durationSeconds,
          aspect_ratio: request.aspectRatio === 'portrait' ? '9:16' : request.aspectRatio === 'square' ? '1:1' : '16:9',
          resolution: request.resolution ?? '768p',
          enable_safety_checker: true,
        }),
        signal,
      });
      const raw = await response.text();
      if (!response.ok) throw failureFromHttpStatus(this.id, response.status, raw);
      const body = JSON.parse(raw) as FalResponse;
      if (!body.request_id) throw failureFromHttpStatus(this.id, 502, 'fal response missing request_id');
      return {
        providerJobId: body.request_id,
        provider: this.id,
        status: 'queued',
        statusUrl: body.status_url ?? `https://queue.fal.run/${model}/requests/${body.request_id}/status`,
        outputUrl: body.response_url ?? `https://queue.fal.run/${model}/requests/${body.request_id}`,
        estimatedCostUsd: request.durationSeconds * (model.includes('turbo') ? 0.015 : 0.03),
      };
    });
  }

  async getJob(job: Pick<VideoGenerationJob, 'providerJobId' | 'statusUrl'> & { outputUrl?: string }): Promise<VideoGenerationJob> {
    const statusUrl = job.statusUrl ?? `https://queue.fal.run/${this.videoModel}/requests/${job.providerJobId}/status`;
    const statusResponse = await this.run((signal) => this.fetchImpl(statusUrl, {
      headers: { authorization: `Key ${this.apiKey}` }, signal,
    }));
    const statusText = await statusResponse.text();
    if (!statusResponse.ok) throw failureFromHttpStatus(this.id, statusResponse.status, statusText);
    const statusBody = JSON.parse(statusText) as { status?: string; error?: string };
    const state = String(statusBody.status ?? 'IN_QUEUE').toUpperCase();
    if (state === 'FAILED') return { ...job, provider: this.id, status: 'failed', error: { code: 'FAL_JOB_FAILED', message: statusBody.error ?? 'fal video job failed', retryable: true } };
    if (state !== 'COMPLETED') return { ...job, provider: this.id, status: state === 'IN_PROGRESS' ? 'running' : 'queued' };
    const responseUrl = job.outputUrl ?? `https://queue.fal.run/${this.videoModel}/requests/${job.providerJobId}`;
    const outputResponse = await this.run((signal) => this.fetchImpl(responseUrl, {
      headers: { authorization: `Key ${this.apiKey}` }, signal,
    }));
    const outputText = await outputResponse.text();
    if (!outputResponse.ok) throw failureFromHttpStatus(this.id, outputResponse.status, outputText);
    const output = JSON.parse(outputText) as FalResponse;
    if (!output.video?.url) throw failureFromHttpStatus(this.id, 502, 'fal completed response missing video.url');
    return { ...job, provider: this.id, status: 'succeeded', outputUrl: output.video.url, mimeType: output.video.content_type ?? 'video/mp4' };
  }

  async cancel(job: Pick<VideoGenerationJob, 'providerJobId'>): Promise<void> {
    const url = `https://queue.fal.run/${this.videoModel}/requests/${job.providerJobId}/cancel`;
    const response = await this.run((signal) => this.fetchImpl(url, {
      method: 'PUT', headers: { authorization: `Key ${this.apiKey}` }, signal,
    }));
    if (!response.ok && response.status !== 409) {
      throw failureFromHttpStatus(this.id, response.status, await response.text());
    }
  }

  async generate(request: ImageGenRequest): Promise<MediaItem> {
    return this.run(async (signal) => {
      const size = request.width && request.height
        ? { width: request.width, height: request.height }
        : SIZES[request.aspectRatio ?? 'square'];
      const response = await this.fetchImpl(`https://queue.fal.run/${this.model}`, {
        method: 'POST',
        headers: {
          authorization: `Key ${this.apiKey}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          prompt: request.prompt,
          negative_prompt: request.negativePrompt,
          image_size: size,
          num_images: 1,
        }),
        signal,
      });
      const text = await response.text();
      if (!response.ok) {
        throw failureFromHttpStatus(this.id, response.status, text);
      }
      let body = JSON.parse(text) as FalResponse;
      if (!body.images?.[0]?.url && body.response_url) {
        if (body.status_url && body.status !== 'COMPLETED') {
          for (let attempt = 0; attempt < 30; attempt++) {
            const stRes = await this.fetchImpl(body.status_url, {
              headers: { authorization: `Key ${this.apiKey}` },
              signal,
            });
            if (stRes.ok) {
              const st = (await stRes.json()) as { status?: string };
              if (st.status === 'COMPLETED') break;
              if (st.status === 'FAILED') throw failureFromHttpStatus(this.id, 502, 'fal queue job failed');
            }
            await new Promise((r) => setTimeout(r, 500));
          }
        }
        const resOut = await this.fetchImpl(body.response_url, {
          headers: { authorization: `Key ${this.apiKey}` },
          signal,
        });
        const outText = await resOut.text();
        if (!resOut.ok) throw failureFromHttpStatus(this.id, resOut.status, outText);
        body = JSON.parse(outText) as FalResponse;
      }
      const image = body.images?.[0];
      if (!image?.url) {
        throw failureFromHttpStatus(this.id, 502, 'fal response missing images[0].url');
      }
      const tags = request.prompt.split(/\s+/).filter(Boolean).slice(0, 5);
      return {
        provider: 'fal',
        providerItemId: image.url,
        kind: 'image',
        url: image.url,
        downloadUrl: image.url,
        license: 'enhanced',
        width: image.width ?? size.width,
        height: image.height ?? size.height,
        mimeType: image.content_type,
        tags,
        score: 7,
      };
    });
  }
}
