import { readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { ProviderBase } from '../base.js';
import type { RenderProvider, RenderRequest, RenderResult } from '../families.js';
import type { ProviderOptions } from '../types.js';
import { renderRenderPlan } from '@cineflow/renderer';
import { renderPlanSchema } from '@cineflow/shared';

/**
 * Real Remotion provider (Phase 11). Reads the RenderPlan and executes the
 * deterministic render pipeline with the Remotion compositor: it generates a
 * composition from the plan, bundles it, renders it, and validates it.
 */
export class RemotionProvider extends ProviderBase implements RenderProvider {
  readonly id = 'remotion' as const;
  readonly capabilities = ['render'] as const;

  constructor(
    private readonly apiKey = '',
    options: ProviderOptions = {},
  ) {
    super({ ...options, maxAttempts: 1 });
  }

  async render(request: RenderRequest): Promise<RenderResult> {
    return this.run(async () => {
      void this.apiKey;
      const plan = renderPlanSchema.parse(JSON.parse(readFileSync(request.manifestPath, 'utf8')));
      const assets: Record<string, string> = {};
      const audioAssets: Record<string, string> = {};
      for (const track of plan.videoTracks) {
        if (track.assetRef && track.sourcePath) assets[track.assetRef] = track.sourcePath;
      }
      for (const track of plan.audioTracks) {
        if (track.assetRef && track.sourcePath) audioAssets[track.assetRef] = track.sourcePath;
      }
      const manifest = await renderRenderPlan({
        plan,
        assets,
        audioAssets,
        config: {
          aspectRatio: plan.project.aspectRatio,
          fps: plan.project.fps as 24 | 25 | 30 | 60,
          format: plan.output.format,
          videoCodec: plan.output.videoCodec,
          audioCodec: plan.output.audioCodec,
          crf: plan.output.quality?.crf ?? 20,
          preset: plan.output.quality?.preset ?? 'veryfast',
          providerVersion: plan.versions.providerVersion,
        },
        provider: 'remotion',
        workDir: join(dirname(request.outputPath), 'work'),
        outputPath: request.outputPath,
      });
      const stats = statSync(manifest.artifact.path);
      return { outputPath: manifest.artifact.path, durationMs: manifest.artifact.durationMs, sizeBytes: stats.size };
    });
  }
}
