import type { RenderProvider, RenderResult } from '@cineflow/providers';
import type { Tool, ToolContext } from '../types.js';

export interface RenderTimelineInput {
  manifestPath: string;
  outputPath: string;
  width?: number;
  height?: number;
  fps?: number;
}

/**
 * RenderTimeline: render a timeline manifest to video through the render
 * providers (ffmpeg today, remotion in Phase 7). Deterministic executors
 * only; no creative decisions here.
 */
export class RenderTimelineTool implements Tool<RenderTimelineInput, RenderResult> {
  readonly id = 'render-timeline' as const;
  readonly description = 'render a timeline manifest to video';

  async execute(input: RenderTimelineInput, context: ToolContext): Promise<RenderResult> {
    const providers = context.providers.byCapability('render') as unknown as RenderProvider[];
    if (providers.length === 0) {
      throw new Error('no render providers registered');
    }
    const failures: string[] = [];
    for (const provider of providers) {
      try {
        return await provider.render({
          manifestPath: input.manifestPath,
          outputPath: input.outputPath,
          width: input.width,
          height: input.height,
          fps: input.fps,
        });
      } catch (error) {
        failures.push(`${(provider as unknown as { id: string }).id}: ${(error as Error).message}`);
      }
    }
    throw new Error(`all render providers failed: ${failures.join('; ')}`);
  }
}
