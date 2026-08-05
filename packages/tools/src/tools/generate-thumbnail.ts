import type { MediaItem } from '@cineflow/shared';
import type { ImageGenProvider } from '@cineflow/providers';
import type { Tool, ToolContext } from '../types.js';

export interface GenerateThumbnailInput {
  title: string;
  hook?: string;
  aspectRatio?: 'landscape' | 'portrait' | 'square';
}

/**
 * GenerateThumbnail: thumbnail image via image-gen providers. The concept
 * comes from the thumbnail agent; this tool only executes it.
 */
export class GenerateThumbnailTool implements Tool<GenerateThumbnailInput, MediaItem> {
  readonly id = 'generate-thumbnail' as const;
  readonly description = 'generate a thumbnail image from a concept';

  async execute(input: GenerateThumbnailInput, context: ToolContext): Promise<MediaItem> {
    const providers = context.providers.byCapability('image-generation') as unknown as ImageGenProvider[];
    if (providers.length === 0) {
      throw new Error('no image generation providers registered');
    }
    const prompt = `YouTube thumbnail, bold readable title text "${input.title}"${input.hook ? `, hook: ${input.hook}` : ''}, high contrast, no watermark`;
    const failures: string[] = [];
    for (const provider of providers) {
      try {
        return await provider.generate({ prompt, aspectRatio: input.aspectRatio ?? 'landscape' });
      } catch (error) {
        failures.push(`${(provider as unknown as { id: string }).id}: ${(error as Error).message}`);
      }
    }
    throw new Error(`all image generation providers failed: ${failures.join('; ')}`);
  }
}
