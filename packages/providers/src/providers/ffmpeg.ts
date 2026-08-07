import { spawn } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { ProviderBase } from '../base.js';
import type { RenderProvider, RenderRequest, RenderResult } from '../families.js';
import type { ProviderOptions } from '../types.js';
import { renderRenderPlan } from '@cineflow/renderer';
import { renderPlanSchema } from '@cineflow/shared';

/**
 * Real FFmpeg provider (Phase 11). Reads the RenderPlan (passed through the
 * existing manifestPath field) and executes the deterministic render pipeline
 * with the FFmpeg encoder. The RenderProvider interface is unchanged.
 */
export class FfmpegProvider extends ProviderBase implements RenderProvider {
  readonly id = 'ffmpeg' as const;
  readonly capabilities = ['render'] as const;

  constructor(
    private readonly binaryPath = 'ffmpeg',
    options: ProviderOptions = {},
  ) {
    super({ ...options, maxAttempts: 1 });
  }

  async render(request: RenderRequest): Promise<RenderResult> {
    return this.run(async () => {
      const plan = renderPlanSchema.parse(JSON.parse(readFileSync(request.manifestPath, 'utf8')));
      const assets: Record<string, string> = {};
      const audioAssets: Record<string, string> = {};
      for (const track of plan.videoTracks) {
        if (track.assetRef && track.sourcePath) assets[track.assetRef] = track.sourcePath;
      }
      for (const track of plan.audioTracks) {
        if (track.assetRef && track.sourcePath) audioAssets[track.assetRef] = track.sourcePath;
      }
      void this.binaryPath;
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
        provider: 'ffmpeg',
        workDir: join(dirname(request.outputPath), 'work'),
        outputPath: request.outputPath,
      });
      const stats = statSync(manifest.artifact.path);
      return { outputPath: manifest.artifact.path, durationMs: manifest.artifact.durationMs, sizeBytes: stats.size };
    });
  }
}

/** Run a process with a kill-on-abort signal. Kept for the hyperframes
 *  provider which shells out directly. */
export function runProcess(binary: string, args: string[], signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(binary, args, { stdio: 'inherit' });
    signal?.addEventListener('abort', () => child.kill('SIGKILL'));
    child.on('error', reject);
    child.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`${binary} exited with code ${code}`))));
  });
}
