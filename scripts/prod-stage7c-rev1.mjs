#!/usr/bin/env node
/**
 * STAGE 7c (Authoritative Revision / Final Render Entrypoint):
 * Delegates directly to `executeAuthoritativeRender()` so that initial renders
 * and revision-loop re-renders execute the exact same authoritative pipeline:
 *   TimelinePlan -> EditPlan -> compileRenderPlan -> renderRenderPlan -> final.mp4
 *
 * Retained as an entrypoint for revision-loop callers and standalone scripts.
 */
import { WORK_DIR } from './lib/ctx.mjs';
import { executeAuthoritativeRender } from './lib/authoritative-plan.mjs';

function arg(name, def) {
  const i = process.argv.indexOf(name);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : def;
}

const revArg = arg('--revision', undefined);
const revision = revArg !== undefined ? Number(revArg) : undefined;

const result = await executeAuthoritativeRender({
  workDir: WORK_DIR,
  revision,
});

console.log('V2_RENDER:', JSON.stringify({
  revision: result.lineage.revision,
  renderPlanId: result.renderPlan.renderPlanId,
  editPlanId: result.editPlan.editPlanId,
  timelineId: result.timelinePlan.planId,
  durationMs: result.manifest.artifact?.durationMs,
  size: result.manifest.artifact?.sizeBytes,
  validation: result.manifest.validation?.passed,
}));
console.log(`FINAL_MP4_OK path=${result.outputPath} duration=${((result.manifest.artifact?.durationMs ?? 0) / 1000).toFixed(2)}s`);
