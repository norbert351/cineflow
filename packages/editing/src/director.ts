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
import { buildBeats } from './beats.js';
import { detectBoredom } from './boredom.js';
import { checkOpeningAlignment } from './opening.js';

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

  // 5b. Editorial beat layer: every narration beat gets a full shot design,
  // hard reuse enforcement and VISUAL_GAP detection. Reuse violations and
  // visual gaps become visible edit decisions so QA can audit them. The
  // semantic-reuse layer (different files, same visual experience) and the
  // contrast layer (same modality repeated) are checked here too.
  const beatResult = buildBeats({ channel, timelinePlan, scenePlan, visualPlan, analysis });
  const beatDecisions: EditDecision[] = [
    ...beatResult.reuseViolations.map((entry) => ({
      decisionId: `dec-reuse-${entry}-beat-builder`,
      type: 'replace' as const,
      regionId: `region-${entry.split(':')[0]}`,
      sceneId: entry.split(':')[0],
      reason: `asset ${entry.split(':')[1]} exceeded the reuse limit without an acceptable reason; a replacement is required`,
      source: 'beat-builder',
      priority: 0.9,
      confidence: 1,
      expectedEffect: 'repeated assets are replaced so no asset becomes the visual identity of the video',
      dependencies: [],
      params: { reuseViolation: true },
    })),
    ...beatResult.visualGaps.map((sentenceId) => ({
      decisionId: `dec-gap-${sentenceId}-beat-builder`,
      type: 'replace' as const,
      regionId: 'unknown',
      reason: `narration beat ${sentenceId} has no visual (VISUAL_GAP); the beat must be resolved before render`,
      source: 'beat-builder',
      priority: 0.95,
      confidence: 1,
      expectedEffect: 'every narration beat is resolved with a visual',
      dependencies: [],
      params: { visualGap: true, narrationRef: sentenceId },
    })),
    ...beatResult.semanticReuseViolations.map((entry, i) => ({
      decisionId: `dec-semantic-reuse-${i}-beat-builder`,
      type: 'replace' as const,
      regionId: `region-${entry.sceneId}`,
      sceneId: entry.sceneId,
      reason: `narration beat in scene ${entry.sceneId} repeats the semantic signature '${entry.signature.slice(0, 80)}'; a different file with the same subject/angle/action/environment is still visually repetitive`,
      source: 'beat-builder',
      priority: 0.85,
      confidence: 0.9,
      expectedEffect: 'a different visual MODALITY or composition replaces the repeated semantic experience',
      dependencies: [],
      params: { semanticReuseViolation: true, signature: entry.signature },
    })),
    ...beatResult.contrastViolations.map((entry, i) => ({
      decisionId: `dec-contrast-${i}-beat-builder`,
      type: 'replace' as const,
      regionId: `region-${entry.sceneId}`,
      sceneId: entry.sceneId,
      reason: `visual modality '${entry.visualType}' repeats ${entry.run} beats in a row; the edit needs contrast (wide → close-up → diagram → comparison)`,
      source: 'beat-builder',
      priority: 0.8,
      confidence: 0.85,
      expectedEffect: 'a different visual type breaks the monotony of consecutive same-modality beats',
      dependencies: [],
      params: { contrastViolation: true, visualType: entry.visualType, run: entry.run },
    })),
  ];

  // 6. Attention planning.
  const attentionMap = analyzeAttention({ channel, timelinePlan, visualPlan });

  // 7. Assemble decisions from every engine.
  const decisions = assembleDecisions({ timelinePlan, rhythmMap, pacingDirectives, transitionMap, motionMap, attentionMap, audioInteractions });

  const timelineId = timelinePlan.planId;
  const scriptId = timelinePlan.scriptId;
  let editVersion = 1;

  // Editorial beat layer: every narration beat gets a full shot design. The
  // boredom detector and opening alignment check run on the beat layer and
  // travel inside the EditPlan so QA can audit that they actually ran.
  const boredom = detectBoredom(beatResult.beats);
  const openingAlignment = checkOpeningAlignment({
    beats: beatResult.beats,
    visualPlan,
    // The real hook narration text (not the narrationRef id) so establishing
    // intent can be judged against what the viewer actually hears.
    hookNarrationText: script?.hook ?? script?.selectedHook?.text ?? beatResult.beats[0]?.narrationRef,
  });

  // The ten human-like editorial questions, answered with structure. These
  // travel inside the EditPlan so QA can audit the decisions, and they
  // inform the quality gate — a video that fails these is not professionally
  // edited no matter how technically valid it is.
  const editorialChecklist = buildEditorialChecklist({
    beats: beatResult.beats,
    boredom,
    openingAlignment,
    semanticReuseViolations: beatResult.semanticReuseViolations,
    contrastViolations: beatResult.contrastViolations,
    channel,
  });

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
    decisions: [...decisions, ...beatDecisions],
    rhythmMap,
    transitionMap,
    motionMap,
    attentionMap,
    audioInteractionMap: { entries: audioInteractions },
    beats: beatResult.beats,
    boredomMetrics: boredom.metrics,
    openingAlignment,
    editorialChecklist,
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

/**
 * Answer the ten human-like editorial questions with structure. Every answer
 * is derived from measured plan data (beats, boredom metrics, opening
 * alignment, semantic reuse, contrast), so QA can audit the decisions and
 * the quality gate can block a technically valid but editorially weak video.
 */
function buildEditorialChecklist(input: {
  beats: EditPlan['beats'];
  boredom: ReturnType<typeof detectBoredom>;
  openingAlignment: EditPlan['openingAlignment'];
  semanticReuseViolations: Array<{ sceneId: string; signature: string }>;
  contrastViolations: Array<{ sceneId: string; visualType: string; run: number }>;
  channel: ChannelConfig;
}): EditPlan['editorialChecklist'] {
  const { beats, boredom, openingAlignment, semanticReuseViolations, contrastViolations } = input;
  const issues: string[] = [];
  if (beats.length === 0) {
    return {
      checked: true,
      visualCommunicatesNarration: false,
      visualAddsInformation: false,
      overRepresented: false,
      betterModalityAvailable: true,
      storyDrivenCuts: false,
      musicMatchesEmotion: false,
      sfxHasReason: false,
      enoughVisualVariety: false,
      openingCompelling: false,
      endingEarned: false,
      issues: ['no beats exist; the edit has nothing to evaluate'],
    };
  }

  // Q1: does every beat's visual serve its narration? A beat with a visual
  // gap or a semantic signature that repeats another beat's fails this.
  const visualCommunicatesNarration = beats.every((beat) => Boolean(beat.primaryVisual) && Boolean(beat.visualType));
  if (!visualCommunicatesNarration) issues.push('some beats lack a resolved visual or modality');

  // Q2: does the visual add information? Repeating the same semantic
  // signature adds no new visual information.
  const visualAddsInformation = semanticReuseViolations.length === 0;
  if (!visualAddsInformation) issues.push(`${semanticReuseViolations.length} beat(s) repeat a semantic signature already shown`);

  // Q3: is any visual represented too many times?
  const overRepresented = boredom.metrics.assetNovelty >= 0.5 && boredom.metrics.repetitionRate <= 0.4;
  if (!overRepresented) issues.push(`asset novelty ${boredom.metrics.assetNovelty.toFixed(2)}: assets repeat without editorial justification`);

  // Q4: would a different modality communicate better? Consecutive same
  // modality runs suggest a missed modality switch.
  const betterModalityAvailable = contrastViolations.length === 0;
  if (!betterModalityAvailable) issues.push(`${contrastViolations.length} contrast violation(s): the same modality repeats in a row`);

  // Q5: do cuts happen because the story changed? Story-driven cuts are the
  // beat layer's contract — beats anchor to narration and transitions follow
  // story changes.
  const storyDrivenCuts = beats.every((beat) => beat.narrationRef.length > 0) && beats.length > 1;
  if (!storyDrivenCuts) issues.push('beats are not anchored to narration; cuts may be arbitrary');

  // Q6: does the music match the emotional state? Music states must vary with
  // the story, not sit flat.
  const musicMatchesEmotion = boredom.metrics.audioVariety >= 0.4;
  if (!musicMatchesEmotion) issues.push(`audio variety ${boredom.metrics.audioVariety.toFixed(2)}: music state does not follow the story`);

  // Q7: does the SFX have a reason? Every scheduled SFX carries a purpose.
  const sfxHasReason = beats.every((beat) => beat.sfx.every((sfx) => sfx.purpose.length >= 8));
  if (!sfxHasReason) issues.push('some SFX lack a documented purpose');

  // Q8: is the viewer seeing enough visual variety?
  const enoughVisualVariety = boredom.metrics.visualVariety >= 0.4 && boredom.metrics.shotVariety >= 0.4;
  if (!enoughVisualVariety) issues.push(`visual variety ${boredom.metrics.visualVariety.toFixed(2)} / shot variety ${boredom.metrics.shotVariety.toFixed(2)}: the edit repeats shot types`);

  // Q9: is the opening immediately compelling?
  const openingCompelling = openingAlignment.passed && boredom.metrics.openingStrength >= 0.5;
  if (!openingCompelling) issues.push(`opening alignment ${openingAlignment.passed ? 'passed' : 'failed'}: ${openingAlignment.issues[0] ?? 'opening strength below 0.5'}`);

  // Q10: does the ending feel earned? The final beat should carry the payoff
  // and not be a leftover hold.
  const last = beats[beats.length - 1]!;
  const endingEarned = last.retentionImportance >= 0.8 && last.narrationEndMs - last.narrationStartMs <= 15000;
  if (!endingEarned) issues.push(`the ending beat (${last.beatId}) does not read as an earned payoff`);

  return {
    checked: true,
    visualCommunicatesNarration,
    visualAddsInformation,
    overRepresented,
    betterModalityAvailable,
    storyDrivenCuts,
    musicMatchesEmotion,
    sfxHasReason,
    enoughVisualVariety,
    openingCompelling,
    endingEarned,
    issues,
  };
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
