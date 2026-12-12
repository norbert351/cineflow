import type { MediaItem } from '@cineflow/shared';
import { ProviderBase } from '../base.js';
import { failureFromHttpStatus } from '../errors.js';
import type { ImageGenProvider, ImageGenRequest } from '../families.js';
import type { ProviderOptions } from '../types.js';

export interface BytePlusConfig {
  apiKey: string;
  model: string;
  baseUrl?: string;
}

interface BytePlusResponse {
  data?: Array<{ url?: string; size?: string; output_format?: string }>;
  error?: { code?: string; message?: string };
  usage?: { generated_images?: number; input_images?: number; output_tokens?: number; total_tokens?: number };
}

/** BytePlus ModelArk Seedream image generation and reference-guided editing. */
export class BytePlusProvider extends ProviderBase implements ImageGenProvider {
  readonly id = 'byteplus' as const;
  readonly capabilities = ['image-generation'] as const;
  private readonly apiKey: string;
  private readonly model: string;
  private readonly baseUrl: string;

  constructor(config: BytePlusConfig, options: ProviderOptions = {}) {
    super(options);
    if (!config.model.trim()) throw new Error('BYTEPLUS_SEEDREAM_MODEL must be the ModelArk endpoint ID for Seedream 5.0 Pro');
    this.apiKey = config.apiKey;
    this.model = config.model;
    this.baseUrl = (config.baseUrl ?? 'https://ark.ap-southeast.bytepluses.com/api/v3').replace(/\/$/, '');
  }

  async generate(request: ImageGenRequest): Promise<MediaItem> {
    if (!request.prompt.trim()) throw new Error('image prompt is required');
    if ((request.referenceImageUrls?.length ?? 0) > 10) throw new Error('Seedream 5.0 Pro accepts at most 10 reference images');
    return this.run(async (signal) => {
      const body: Record<string, unknown> = {
        model: this.model,
        prompt: [request.prompt, request.aspectRatio ? `Compose in a ${request.aspectRatio} aspect ratio.` : '', request.negativePrompt?.trim() ? `Avoid these elements: ${request.negativePrompt.trim()}` : ''].filter(Boolean).join('\n'),
        size: (request.resolution ?? '2K').toUpperCase(),
        response_format: 'url',
        output_format: 'png',
        watermark: false,
      };
      if (request.referenceImageUrls?.length) body.image = request.referenceImageUrls;
      const response = await this.fetchImpl(`${this.baseUrl}/images/generations`, {
        method: 'POST',
        headers: { authorization: `Bearer ${this.apiKey}`, 'content-type': 'application/json' },
        body: JSON.stringify(body),
        signal,
      });
      const raw = await response.text();
      if (!response.ok) throw failureFromHttpStatus(this.id, response.status, raw);
      const result = JSON.parse(raw) as BytePlusResponse;
      const image = result.data?.[0];
      if (!image?.url) throw failureFromHttpStatus(this.id, 502, result.error?.message ?? 'BytePlus response did not contain data[0].url');
      const dimensions = image.size?.match(/^(\d+)x(\d+)$/);
      return {
        provider: this.id,
        providerItemId: image.url,
        kind: 'image',
        url: image.url,
        downloadUrl: image.url,
        license: 'standard',
        width: dimensions ? Number(dimensions[1]) : undefined,
        height: dimensions ? Number(dimensions[2]) : undefined,
        mimeType: image.output_format === 'jpeg' ? 'image/jpeg' : 'image/png',
        tags: request.prompt.split(/\s+/).filter(Boolean).slice(0, 8),
        score: 8,
      };
    });
  }
}
