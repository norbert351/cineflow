import type { RenderManifest } from '@cineflow/shared';
import { executeRender, type RenderPipelineInput } from './pipeline.js';
import { RenderJob } from './job.js';

/**
 * Queue/orchestration stage handler. Receives the editing stage output (the
 * approved EditPlan) plus the production context, runs the render, and
 * returns the validated RenderManifest for the render-output.v1 contract.
 */

export interface RenderStageContext {
  stage: string;
  revision: number;
  runId: string;
  productionId: string;
  workflowName: string;
  /** Upstream stage outputs by contract name. */
  getOutput(contract: string): Record<string, unknown> | undefined;
  inputs?: Record<string, unknown>;
}

export interface RenderStageOptions {
  /** assetRef → path. */
  assets?: Record<string, string>;
  /** audio key → path. */
  audioAssets?: Record<string, string>;
  workDir: string;
  outputPath: string;
  provider?: 'ffmpeg' | 'remotion';
  onProgress?: (progress: { state: string; label: string; ratio: number }) => void;
  signal?: AbortSignal;
}

export function renderStageHandler(options: RenderStageOptions) {
  return async (ctx: RenderStageContext): Promise<RenderManifest> => {
    const editing = ctx.getOutput('edit-planning-output.v1') ?? ctx.inputs?.editPlan;
    if (!editing) {
      throw new Error('render stage requires the editing stage output (edit-planning-output.v1)');
    }
    const job = new RenderJob({
      onProgress: options.onProgress,
      signal: options.signal,
    });
    return executeRender({
      editPlan: editing as RenderPipelineInput['editPlan'],
      timelinePlan: (ctx.inputs?.timelinePlan ?? {}) as RenderPipelineInput['timelinePlan'],
      channel: (ctx.inputs?.channel ?? {}) as RenderPipelineInput['channel'],
      assets: options.assets ?? {},
      audioAssets: options.audioAssets ?? {},
      config: ctx.inputs?.renderConfig as RenderPipelineInput['config'],
      provider: options.provider,
      workDir: options.workDir,
      outputPath: options.outputPath,
      job,
    });
  };
}
