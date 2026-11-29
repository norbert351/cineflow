#!/usr/bin/env node
/**
 * STAGE 7 (Authoritative Unified Render):
 * Executes the single authoritative production render path:
 *   ScriptReport + ScenePlan + VisualPlan
 *   -> TimelinePlan (@cineflow/timeline)
 *   -> EditPlan (@cineflow/editing)
 *   -> RenderPlan (@cineflow/render-plan compileRenderPlan)
 *   -> Media Preparation (@cineflow/media-processing with FsProcessingCache)
 *   -> Audio Mixing (@cineflow/audio-renderer)
 *   -> Final Rendering & Validation (@cineflow/renderer renderRenderPlan)
 *
 * Writes final.mp4 and render-manifest.json in the production work directory.
 * No competing or duplicate RenderPlan is ever constructed.
 */
import { WORK_DIR } from './lib/ctx.mjs';
import { executeAuthoritativeRender } from './lib/authoritative-plan.mjs';

function arg(name, def) {
  const i = process.argv.indexOf(name);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : def;
}

const revArg = arg('--revision', undefined);
const revision = revArg !== undefined ? Number(revArg) : undefined;
const provider = arg('--provider', 'ffmpeg');

const t0 = Date.now();
const result = await executeAuthoritativeRender({
  workDir: WORK_DIR,
  revision,
  provider,
});
const renderMs = Date.now() - t0;

console.log('RENDER_MANIFEST:', JSON.stringify({
  revision: result.lineage.revision,
  timelineId: result.timelinePlan.planId,
  editPlanId: result.editPlan.editPlanId,
  renderPlanId: result.renderPlan.renderPlanId,
  artifact: result.manifest.artifact?.path,
  durationMs: result.manifest.artifact?.durationMs,
  sizeBytes: result.manifest.artifact?.sizeBytes,
  hasAudio: result.manifest.artifact?.hasAudio,
  validation: result.manifest.validation?.passed,
  hashes: result.renderPlan.hashes,
  artifactFingerprint: result.lineage.artifactFingerprint,
  renderMs,
}));
console.log(`FINAL_MP4_OK path=${result.outputPath} duration=${((result.manifest.artifact?.durationMs ?? 0) / 1000).toFixed(2)}s`);
console.log('RENDER_DONE');
