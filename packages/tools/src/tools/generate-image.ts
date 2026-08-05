import type { MediaItem } from '@cineflow/shared';
import type { ImageGenProvider } from '@cineflow/providers';
import type { Tool, ToolContext } from '../types.js';

export interface GenerateImageInput {
  prompt: string;
  aspectRatio?: 'landscape' | 'portrait' | 'square';
  width?: number;
  height?: number;
  negativePrompt?: string;
}

/**
 * GenerateImage: AI image generation across image-gen providers.
 * Returns the first successful generation.
 */
export class GenerateImageTool implements Tool<GenerateImageInput, MediaItem> {
  readonly id = 'generate-image' as const;
  readonly description = 'generate an AI image from a prompt';

  async execute(input: GenerateImageInput, context: ToolContext): Promise<MediaItem> {
    const providers = context.providers.byCapability('image-generation') as unknown as ImageGenProvider[];
    if (providers.length === 0) {
      throw new Error('no image generation providers registered');
    }
    const failures: string[] = [];
    for (const provider of providers) {
      try {
        return await provider.generate({
          prompt: input.prompt,
          aspectRatio: input.aspectRatio,
          width: input.width,
          height: input.height,
          negativePrompt: input.negativePrompt,
        });
      } catch (error) {
        failures.push(`${(provider as unknown as { id: string }).id}: ${(error as Error).message}`);
      }
    }
    throw new Error(`all image generation providers failed: ${failures.join('; ')}`);
  }
}
