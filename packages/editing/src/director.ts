import type {
  ChannelConfig,
  CreativeBlueprint,
  EditDecision,
  EditPlan,
  ResearchReport,
  ScenePlan,
  ScriptReport,
  TimelinePlan,
  VisualPlan,
} from '@cineflow/shared';
import { editPlanSchema } from '@cineflow/shared';
import { createDecision } from '@cineflow/edit-decisions';
import { analyzeRhythm, recommendPacing } from '@cineflow/rhythm';
import { directTransitions } from '@cineflow/transition-direction';
import { directMotion } from '@cineflow/motion-direction';
import { analyzeAttention } from '@cineflow/attention';
import { reviewEdit } from '@cineflow/edit-review';
import { reviseEdit } from '@cineflow/edit-revision';
import { analyzeEdit } from './analysis.js';
import { planAudioInteractions } from './audio.js';

/**
 * Editing Director. Consumes the approved TimelinePlan plus the upstream
 * research, script, blueprint, scene, and visual plans, and produces the
 * EditPlan: renderer-agnostic edit decisions, rhythm, transition, motion,
 * attention, and audio interaction maps, the quality review, and the
 * revision history. It never researches, rewrites narration, searches for
 * media, or renders.
 */

export interface EditingDirectorInput {
  channel: ChannelConfig;
  research?: ResearchReport;
  script?: ScriptReport;
  creativeBlueprint?: CreativeBlueprint;
  scenePlan?: ScenePlan;
  visualPlan?: VisualPlan;
  timelinePlan: TimelinePlan;
  passThreshold?: number;
  maxRevisions?: number;
}

export const DEFAULT_PASS_THRESHOLD = 0.8;
export const DEFAULT_MAX_REVISIONS = 3;

export function buildEditPlan(input: EditingDirectorInput): EditPlan {
  const { channel, script, creativeBlueprint, scenePlan, visualPlan, timelinePlan } = input;
  const passThreshold = input.passThreshold ?? channel.qualityGate.passThreshold / 10;
  const maxRevisions = input.maxRevisions ?? channel.qualityGate.maxRevisions ?? DEFAULT_MAX_REVISIONS;

  // 1. Edit analysis: understand the full production first.
  const analysis = analyzeEdit({ channel, script, creativeBlueprint, scenePlan, visualPlan, timelinePlan });

  // 2. Rhythm analysis and adaptive pacing.
  const rhythmMap = analyzeRhythm(timelinePlan);
  const pacingDirectives = recommendPacing(timelinePlan, rhythmMap);

  // 3. Transition direction.
  const transitionMap = directTransitions(timelinePlan);

  // 4. Motion direction.
  const motionMap = directMotion(timelinePlan);

  // 5. Audio interaction planning.
  const audioInteractions = planAudioInteractions({ timelinePlan, analysis });

  // 6. Attention planning.
  const attentionMap = analyzeAttention({ channel, timelinePlan, visualPlan });

  // 7. Assemble decisions from every engine.
  const decisions = assembleDecisions({ timelinePlan, rhythmMap, pacingDirectives, transitionMap, motionMap, attentionMap, audioInteractions });

  const timelineId = timelinePlan.planId;
  const scriptId = timelinePlan.scriptId;
  let editVersion = 1;
  let plan: EditPlan = {
    schemaVersion: '1.0.0',
    editPlanId: `edit-${timelineId}-v${editVersion}`,
    timelineId,
    scriptId,
    editVersion,
    sourceRefs: {
      scenePlan: scenePlan?.schemaVersion,
      visualPlan: visualPlan?.schemaVersion,
      timelinePlan: timelinePlan.schemaVersion,
    },
    decisions,
    rhythmMap,
    transitionMap,
    motionMap,
    attentionMap,
    audioInteractionMap: { entries: audioInteractions },
    revisionHistory: { entries: [] },
    qualityScore: 0,
    confidence: 0,
    approvalStatus: 'pending',
    review: {
      schemaVersion: '1.0.0',
      editVersion,
      scores: emptyScores(),
      overall: 0,
      issues: [],
      passed: false,
      revision: 0,
    },
  };

  // 8. Quality review and targeted revision loop.
  let review = reviewEdit(plan, { passThreshold, revision: 0 });
  let revision = 0;
  while (!review.passed && revision < maxRevisions) {
    const revised = reviseEdit(plan, {
      visualPlan: visualPlan
        ? {
            scenes: visualPlan.scenes.map((scene) => ({
              sceneId: scene.sceneId,
              alternativeAssets: scene.alternativeAssets,
            })),
          }
        : undefined,
    });
    plan = { ...revised.plan, decisions: revised.plan.decisions };
    revision += 1;
    editVersion += 1;
    plan.editVersion = editVersion;
    plan.editPlanId = `edit-${timelineId}-v${editVersion}`;
    review = reviewEdit(plan, { passThreshold, revision });
    plan.review = review;
  }

  const blockingCritical = review.issues.some((issue) => issue.severity === 'critical');
  plan.qualityScore = review.overall;
  plan.confidence = confidenceFor(plan, review.overall);
  plan.approvalStatus = review.passed ? 'approved' : blockingCritical ? 'rejected' : 'pending';
  plan.review = review;

  const parsed = editPlanSchema.safeParse(plan);
  if (!parsed.success) {
    throw new Error(`edit plan failed contract validation: ${parsed.error.issues.map((issue) => issue.message).join('; ')}`);
  }
  return parsed.data;
}

function assembleDecisions(input: {
  timelinePlan: TimelinePlan;
  rhythmMap: { issues: Array<{ type: string; regionId?: string }> };
  pacingDirectives: Array<{ regionId: string; sceneId: string; adjustment: string; targetMs: number; currentMs: number; reason: string; source: string }>;
  transitionMap: { entries: Array<{ transitionId: string; regionId: string; type: string; durationMs: number; reason: string; confidence: number }> };
  motionMap: { entries: Array<{ motionId: string; regionId: string; sceneId: string; kind: string; reason: string; intensity: number; confidence: number; startMs: number; endMs: number; params: Record<string, string | number | boolean> }> };
  attentionMap: { risks: Array<{ kind: string; level: string; regionId: string; sceneId?: string; recommendation: string }> };
  audioInteractions: Array<{ interactionId: string; kind: string; regionId: string; sceneId?: string; reason: string; confidence: number; params: Record<string, string | number | boolean> }>;
}): EditDecision[] {
  const decisions: EditDecision[] = [];

  for (const directive of input.pacingDirectives) {
    if (directive.adjustment === 'shorter') {
      decisions.push(
        createDecision({
          type: 'trim',
          regionId: directive.regionId,
          sceneId: directive.sceneId,
          reason: directive.reason,
          source: directive.source,
          priority: 0.7,
          expectedEffect: 'tighter pacing on the flagged scene',
          params: { trimMs: Math.max(0, directive.currentMs - directive.targetMs) },
        }),
      );
    } else if (directive.adjustment === 'longer') {
      decisions.push(
        createDecision({
          type: 'extend',
          regionId: directive.regionId,
          sceneId: directive.sceneId,
          reason: directive.reason,
          source: directive.source,
          priority: 0.6,
          expectedEffect: 'breathing room where the rhythm demands it',
          params: { extendMs: Math.max(0, directive.targetMs - directive.currentMs) },
        }),
      );
    }
  }

  for (const transition of input.transitionMap.entries) {
    decisions.push(
      createDecision({
        type: 'transition',
        regionId: transition.regionId,
        reason: transition.reason,
        source: 'transition-director',
        priority: 0.8,
        confidence: transition.confidence,
        expectedEffect: 'boundary transition serves the story',
        params: { transition: transition.type, durationMs: transition.durationMs },
      }),
    );
  }

  for (const motion of input.motionMap.entries) {
    decisions.push(
      createDecision({
        type: motion.kind === 'zoom' ? 'zoom' : motion.kind === 'pan' ? 'pan' : motion.kind === 'speed-ramp' ? 'speed-change' : 'motion',
        regionId: motion.regionId,
        sceneId: motion.sceneId,
        reason: motion.reason,
        source: 'motion-director',
        priority: 0.5,
        confidence: motion.confidence,
        expectedEffect: 'motion with a documented reason',
        params: { effect: motion.kind, intensity: motion.intensity, startMs: motion.startMs, endMs: motion.endMs, ...motion.params },
      }),
    );
  }

  for (const risk of input.attentionMap.risks) {
    if (risk.level === 'high' || risk.level === 'critical') {
      decisions.push(
        createDecision({
          type: risk.kind === 'weak-transition' ? 'transition' : 'graphic',
          regionId: risk.regionId,
          sceneId: risk.sceneId,
          reason: risk.recommendation,
          source: `attention:${risk.kind}`,
          priority: 0.6,
          confidence: 0.65,
          expectedEffect: 'mitigates the attention risk',
          params: { risk: risk.kind },
        }),
      );
    }
  }

  for (const audio of input.audioInteractions) {
    decisions.push(
      createDecision({
        type: audio.kind === 'voiceover-ducking' || audio.kind === 'music-reduction' ? 'audio-ducking' : audio.kind === 'sfx-cue' || audio.kind === 'impact-cue' || audio.kind === 'transition-cue' ? 'sfx-cue' : audio.kind === 'silence' ? 'silence' : 'music-change',
        regionId: audio.regionId,
        sceneId: audio.sceneId,
        reason: audio.reason,
        source: 'audio-planner',
        priority: 0.5,
        confidence: audio.confidence,
        expectedEffect: 'audio interaction supports the scene',
        params: { interaction: audio.kind, ...audio.params },
      }),
    );
  }

  return decisions;
}

function confidenceFor(plan: EditPlan, overall: number): number {
  const scenes = new Set(plan.motionMap.entries.map((entry) => entry.sceneId)).size;
  const coverage = scenes > 0 ? Math.min(1, plan.decisions.length / (scenes * 3)) : 0;
  return Math.min(1, Math.max(0, overall * 0.8 + coverage * 0.2));
}

function emptyScores(): EditPlan['review']['scores'] {
  return {
    narrationAlignment: 0,
    pacing: 0,
    rhythm: 0,
    visualDiversity: 0,
    continuity: 0,
    emotionalAlignment: 0,
    transitionQuality: 0,
    motionQuality: 0,
    attentionRisk: 0,
    effectDiscipline: 0,
    audioInteraction: 0,
    blueprintCompliance: 0,
    timelineIntegrity: 0,
  };
}
