import type { MediaItem } from '@cineflow/shared';
import { ProviderBase } from '../base.js';
import { failureFromHttpStatus } from '../errors.js';
import type { ImageGenProvider, ImageGenRequest, VideoGenProvider, VideoGenRequest, VideoGenerationJob } from '../families.js';
import type { ProviderOptions } from '../types.js';

export interface FalConfig {
  apiKey: string;
  model?: string;
  videoModel?: string;
  textVideoModel?: string;
}

interface FalImage { url?: string; width?: number; height?: number; content_type?: string; }
interface FalResponse {
  request_id?: string;
  status?: string;
  status_url?: string;
  response_url?: string;
  cancel_url?: string;
  images?: FalImage[];
  video?: { url?: string; content_type?: string; file_name?: string; file_size?: number };
}
const SIZES = {
  landscape: { width: 1344, height: 768 },
  portrait: { width: 768, height: 1344 },
  square: { width: 1024, height: 1024 },
} as const;
const TURBO_I2V = 'minimax/h3-max-turbo/image-to-video';
const TURBO_T2V = 'minimax/h3-max-turbo/text-to-video';
const MAX_REFERENCE = 'minimax/h3-max/reference-to-video';

export class FalProvider extends ProviderBase implements ImageGenProvider, VideoGenProvider {
  readonly id = 'fal' as const;
  readonly capabilities = ['image-generation', 'video-generation'] as const;
  private readonly apiKey: string;
  private readonly model: string;
  private readonly videoModel: string;
  private readonly textVideoModel: string;

  constructor(config: FalConfig, options: ProviderOptions = {}) {
    super(options);
    this.apiKey = config.apiKey;
    this.model = config.model ?? 'fal-ai/flux/dev';
    this.videoModel = config.videoModel ?? TURBO_I2V;
    this.textVideoModel = config.textVideoModel ?? TURBO_T2V;
  }

  async submit(request: VideoGenRequest): Promise<VideoGenerationJob> {
    const model = request.model ?? (request.mode === 'text-to-video' ? this.textVideoModel : this.videoModel);
    const allowed = [TURBO_I2V, TURBO_T2V, 'minimax/h3-max/image-to-video', 'minimax/h3-max/text-to-video', MAX_REFERENCE];
    if (!allowed.includes(model)) throw new Error(`unsupported fal video model: ${model}`);
    if (request.mode === 'image-to-video' && !request.referenceImageUrls?.[0]) {
      throw new Error('image-to-video requires at least one reference image URL');
    }
    if (request.mode === 'text-to-video' && model.endsWith('/image-to-video')) {
      throw new Error('text-to-video requires a text-to-video model endpoint');
    }
    if (request.mode === 'image-to-video' && model.endsWith('/text-to-video')) {
      throw new Error('image-to-video requires an image-to-video model endpoint');
    }
    if (request.mode === 'reference-to-video' && model !== MAX_REFERENCE) {
      throw new Error('reference-to-video requires the H3 Max reference-to-video endpoint');
    }
    if (request.mode === 'reference-to-video' && !request.referenceImageUrls?.length) {
      throw new Error('reference-to-video requires at least one reference image URL');
    }
    return this.run(async (signal) => {
      const input: Record<string, unknown> = {
        prompt: request.prompt,
        duration: request.durationSeconds,
        resolution: (request.resolution ?? '768P').toUpperCase(),
        enable_safety_checker: true,
        prompt_expansion_mode: 'disabled',
      };
      if (request.mode === 'image-to-video') input.image_url = request.referenceImageUrls![0];
      if (request.mode === 'reference-to-video') input.reference_images = request.referenceImageUrls;
      if (request.endFrameUrl) input.end_image_url = request.endFrameUrl;
      if (request.mode === 'text-to-video' && request.aspectRatio) {
        input.aspect_ratio = request.aspectRatio === 'portrait' ? '9:16' : request.aspectRatio === 'square' ? '1:1' : '16:9';
      }
      const response = await this.fetchImpl(`https://queue.fal.run/${model}`, {
        method: 'POST',
        headers: { authorization: `Key ${this.apiKey}`, 'content-type': 'application/json' },
        body: JSON.stringify(input),
        signal,
      });
      const raw = await response.text();
      if (!response.ok) throw failureFromHttpStatus(this.id, response.status, raw);
      const body = JSON.parse(raw) as FalResponse;
      if (!body.request_id) throw failureFromHttpStatus(this.id, 502, 'fal response missing request_id');
      const turbo = model.includes('h3-max-turbo');
      const max = model.includes('h3-max') && !turbo;
      return {
        providerJobId: body.request_id,
        provider: this.id,
        model,
        status: 'queued',
        statusUrl: body.status_url ?? `https://queue.fal.run/${model}/requests/${body.request_id}/status`,
        cancelUrl: body.cancel_url ?? `https://queue.fal.run/${model}/requests/${body.request_id}/cancel`,
        outputUrl: body.response_url ?? `https://queue.fal.run/${model}/requests/${body.request_id}`,
        estimatedCostUsd: request.durationSeconds * (turbo ? 0.015 : max ? (model === MAX_REFERENCE ? 0.05 : 0.03) : 0.03),
      };
    });
  }

  async getJob(job: Pick<VideoGenerationJob, 'providerJobId' | 'statusUrl' | 'cancelUrl' | 'model'> & { outputUrl?: string }): Promise<VideoGenerationJob> {
    const model = job.model ?? this.videoModel;
    const statusUrl = job.statusUrl ?? `https://queue.fal.run/${model}/requests/${job.providerJobId}/status`;
    const statusResponse = await this.run((signal) => this.fetchImpl(statusUrl, {
      headers: { authorization: `Key ${this.apiKey}` }, signal,
    }));
    const statusText = await statusResponse.text();
    if (!statusResponse.ok) throw failureFromHttpStatus(this.id, statusResponse.status, statusText);
    const statusBody = JSON.parse(statusText) as { status?: string; error?: string };
    const state = String(statusBody.status ?? 'IN_QUEUE').toUpperCase();
    if (state === 'FAILED') return { ...job, provider: this.id, status: 'failed', error: { code: 'FAL_JOB_FAILED', message: statusBody.error ?? 'fal video job failed', retryable: true } };
    if (state !== 'COMPLETED') return { ...job, provider: this.id, status: state === 'IN_PROGRESS' ? 'running' : 'queued' };
    const responseUrl = job.outputUrl ?? `https://queue.fal.run/${model}/requests/${job.providerJobId}`;
    const outputResponse = await this.run((signal) => this.fetchImpl(responseUrl, {
      headers: { authorization: `Key ${this.apiKey}` }, signal,
    }));
    const outputText = await outputResponse.text();
    if (!outputResponse.ok) throw failureFromHttpStatus(this.id, outputResponse.status, outputText);
    const output = JSON.parse(outputText) as FalResponse;
    if (!output.video?.url) throw failureFromHttpStatus(this.id, 502, 'fal completed response missing video.url');
    return { ...job, provider: this.id, status: 'succeeded', outputUrl: output.video.url, mimeType: output.video.content_type ?? 'video/mp4' };
  }

  async cancel(job: Pick<VideoGenerationJob, 'providerJobId' | 'cancelUrl' | 'model'>): Promise<void> {
    const model = job.model ?? this.videoModel;
    const url = job.cancelUrl ?? `https://queue.fal.run/${model}/requests/${job.providerJobId}/cancel`;
    const response = await this.run((signal) => this.fetchImpl(url, {
      method: 'PUT', headers: { authorization: `Key ${this.apiKey}` }, signal,
    }));
    if (!response.ok && response.status !== 409) throw failureFromHttpStatus(this.id, response.status, await response.text());
  }

  async generate(request: ImageGenRequest): Promise<MediaItem> {
    return this.run(async (signal) => {
      const size = request.width && request.height
        ? { width: request.width, height: request.height }
        : SIZES[request.aspectRatio ?? 'square'];
      const response = await this.fetchImpl(`https://queue.fal.run/${this.model}`, {
        method: 'POST',
        headers: { authorization: `Key ${this.apiKey}`, 'content-type': 'application/json' },
        body: JSON.stringify({ prompt: request.prompt, negative_prompt: request.negativePrompt, image_size: size, num_images: 1 }),
        signal,
      });
      const raw = await response.text();
      if (!response.ok) throw failureFromHttpStatus(this.id, response.status, raw);
      let body = JSON.parse(raw) as FalResponse;
      if (!body.images?.[0]?.url && body.response_url) {
        if (body.status_url && body.status !== 'COMPLETED') {
          for (let attempt = 0; attempt < 30; attempt += 1) {
            const statusResponse = await this.fetchImpl(body.status_url, { headers: { authorization: `Key ${this.apiKey}` }, signal });
            if (statusResponse.ok) {
              const status = await statusResponse.json() as { status?: string };
              if (status.status === 'COMPLETED') break;
              if (status.status === 'FAILED') throw failureFromHttpStatus(this.id, 502, 'fal image queue job failed');
            }
            await new Promise((resolve) => setTimeout(resolve, 500));
          }
        }
        const outputResponse = await this.fetchImpl(body.response_url, { headers: { authorization: `Key ${this.apiKey}` }, signal });
        const outputText = await outputResponse.text();
        if (!outputResponse.ok) throw failureFromHttpStatus(this.id, outputResponse.status, outputText);
        body = JSON.parse(outputText) as FalResponse;
      }
      const image = body.images?.[0];
      if (!image?.url) throw failureFromHttpStatus(this.id, 502, 'fal response missing images[0].url');
      return {
        provider: 'fal', providerItemId: image.url, kind: 'image', url: image.url, downloadUrl: image.url,
        license: 'enhanced', width: image.width ?? size.width, height: image.height ?? size.height,
        mimeType: image.content_type, tags: request.prompt.split(/\s+/).filter(Boolean).slice(0, 5), score: 7,
      };
    });
  }
}
