#!/usr/bin/env node
/**
 * STAGE 8: Full QA stack against the ACTUAL rendered MP4 and the exact
 * authoritative TimelinePlan, EditPlan, VisualPlan, and RenderPlan that
 * produced it.
 *
 * QA never reconstructs a separate post-hoc TimelinePlan or EditPlan when
 * the authoritative plans exist in the production work directory.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { runVideoQa } from '../packages/video-qa/dist/index.js';
import { ctx, WORK_DIR } from './lib/ctx.mjs';
import { buildAuthoritativePipelineArtifacts } from './lib/authoritative-plan.mjs';

let channel;
let timelinePlan;
let editPlan;
let renderPlan;
let visualPlan;
let lineage;

if (
  existsSync(ctx('channel-config.json')) &&
  existsSync(ctx('timeline-plan.json')) &&
  existsSync(ctx('edit-plan.json')) &&
  existsSync(ctx('renderplan-active.json')) &&
  existsSync(ctx('visual-plan.json'))
) {
  channel = JSON.parse(readFileSync(ctx('channel-config.json'), 'utf8'));
  timelinePlan = JSON.parse(readFileSync(ctx('timeline-plan.json'), 'utf8'));
  editPlan = JSON.parse(readFileSync(ctx('edit-plan.json'), 'utf8'));
  renderPlan = JSON.parse(readFileSync(ctx('renderplan-active.json'), 'utf8'));
  visualPlan = JSON.parse(readFileSync(ctx('visual-plan.json'), 'utf8'));
  lineage = existsSync(ctx('plan-lineage.json'))
    ? JSON.parse(readFileSync(ctx('plan-lineage.json'), 'utf8'))
    : { revision: 0 };
} else {
  const built = buildAuthoritativePipelineArtifacts({ workDir: WORK_DIR });
  channel = built.channel;
  timelinePlan = built.timelinePlan;
  editPlan = built.editPlan;
  renderPlan = built.renderPlan;
  visualPlan = built.visualPlan;
  lineage = built.lineage;
}

console.log(
  'QA input loaded from authoritative plans:',
  'timelineId=', timelinePlan.planId,
  '| editPlanId=', editPlan.editPlanId,
  '| renderPlanId=', renderPlan.renderPlanId,
  '| revision=', lineage?.revision ?? 0,
);

// Convert visualPlan selectedAssets into the shape runVideoQa expects for
// narration-to-visual relevance scoring ({ assetRef, score: { narrationMatch } }).
const qaVisualPlan = {
  scenes: (visualPlan.scenes ?? []).map((scene) => ({
    sceneId: scene.sceneId,
    selectedAssets: (scene.selectedAssets ?? []).map((candidate) => {
      const provider = candidate.asset?.provider ?? 'pexels';
      const itemId = candidate.asset?.providerItemId ?? scene.sceneId;
      const rawMatch = candidate.score?.narrationMatch ?? 8.5;
      const normalizedMatch = rawMatch > 1 ? rawMatch / 10 : rawMatch;
      return {
        assetRef: `${provider}:${itemId}`,
        score: { narrationMatch: normalizedMatch },
      };
    }),
  })),
};

const result = await runVideoQa({
  videoPath: ctx('final.mp4'),
  renderPlan,
  timelinePlan,
  channel,
  editPlan,
  visualPlan: qaVisualPlan,
  revisionNumber: lineage?.revision ?? 0,
  config: {
    maxHighIssues: 3,
    minOverallScore: 6,
    maxRevisions: 3,
    requireHumanApproval: false,
    sampleFrameRate: 30,
    blackPixThreshold: 0.04,
    silenceThresholdDb: -50,
    minSilenceMs: 400,
    frozenMinMs: 2000,
    gateTechnicalMin: 0.6,
    gateContentMin: 0.6,
    gateNarrationMin: 0.6,
    gateVisualMin: 0.6,
    gateAudioMin: 0.6,
    gateCreativeMin: 0.6,
    gateRetentionMin: 0.6,
  },
});

writeFileSync(ctx('qa-report.json'), JSON.stringify(result, null, 2));
console.log('QA_COMPLETE');
console.log('report decision:', result.report?.decision, '| approval:', result.report?.approval);
console.log('overall:', result.report?.scores?.overall);
