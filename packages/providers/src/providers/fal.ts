import type { MediaItem } from '@cineflow/shared';
import { ProviderBase } from '../base.js';
import { failureFromHttpStatus } from '../errors.js';
import type { ImageGenProvider, ImageGenRequest } from '../families.js';
import type { ProviderOptions } from '../types.js';

export interface FalConfig {
  apiKey: string;
  model?: string;
}

interface FalImage {
  url?: string;
  width?: number;
  height?: number;
  content_type?: string;
}

interface FalResponse {
  images?: FalImage[];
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
export class FalProvider extends ProviderBase implements ImageGenProvider {
  readonly id = 'fal' as const;
  readonly capabilities = ['image-generation'] as const;

  private readonly apiKey: string;
  private readonly model: string;

  constructor(config: FalConfig, options: ProviderOptions = {}) {
    super(options);
    this.apiKey = config.apiKey;
    this.model = config.model ?? 'fal-ai/flux/dev';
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
      const body = JSON.parse(text) as FalResponse;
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
