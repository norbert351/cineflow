#!/usr/bin/env node
/**
 * STAGE 7a (Authoritative Planning):
 *   ScriptReport + ScenePlan + VisualPlan + CreativeBlueprint
 *   -> buildTimelinePlan() (@cineflow/timeline)
 *   -> buildEditPlan() (@cineflow/editing)
 *   -> compileRenderPlan() (@cineflow/render-plan)
 *
 * Persists timeline-plan.json, edit-plan.json, renderplan.json,
 * renderplan-active.json, vision-scenes.json, and plan-lineage.json in the
 * production work directory.
 */
import { WORK_DIR } from './lib/ctx.mjs';
import { buildAuthoritativePipelineArtifacts } from './lib/authoritative-plan.mjs';

function arg(name, def) {
  const i = process.argv.indexOf(name);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : def;
}

const revArg = arg('--revision', undefined);
const revision = revArg !== undefined ? Number(revArg) : undefined;

const result = buildAuthoritativePipelineArtifacts({
  workDir: WORK_DIR,
  revision,
});

console.log('AUTHORITATIVE_PLANS_BUILT:', JSON.stringify({
  revision: result.lineage.revision,
  timelineId: result.timelinePlan.planId,
  timelinePassed: result.timelinePlan.validation.passed,
  editPlanId: result.editPlan.editPlanId,
  editApproval: result.editPlan.approvalStatus,
  editQualityScore: result.editPlan.qualityScore,
  renderPlanId: result.renderPlan.renderPlanId,
  videoTracks: result.renderPlan.videoTracks.length,
  audioTracks: result.renderPlan.audioTracks.length,
  captions: result.renderPlan.captions?.entries?.length ?? 0,
  transitions: result.renderPlan.transitions.length,
  durationMs: result.renderPlan.project.durationMs,
  hashes: result.renderPlan.hashes,
  artifactFingerprint: result.lineage.artifactFingerprint,
}));
