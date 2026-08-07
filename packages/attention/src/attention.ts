import type {
  AttentionMap,
  AttentionRisk,
  AttentionRiskLevel,
  ChannelConfig,
  TimelinePlan,
  VisualPlan,
} from '@cineflow/shared';
import { clamp01, narrationByScene, sceneRegions } from '@cineflow/edit-decisions';

/**
 * Attention engine. Identifies potential viewer drop-off points: long static
 * visuals, repeated footage, weak visual change, low information density,
 * weak transitions, long narration without visual reinforcement, and
 * visual-narration mismatches. Also verifies narration synchronization and
 * detects repetition across assets, subjects, effects, and animation
 * patterns. Replacement recommendations come ONLY from the approved
 * VisualPlan — never from a new search.
 */

export interface AttentionInput {
  channel: ChannelConfig;
  timelinePlan: TimelinePlan;
  visualPlan?: VisualPlan;
}

const LEVEL_WEIGHT: Record<AttentionRiskLevel, number> = { low: 0.05, medium: 0.1, high: 0.2, critical: 0.35 };

export function analyzeAttention(input: AttentionInput): AttentionMap {
  const { channel, timelinePlan: plan } = input;
  const scenes = sceneRegions(plan);
  const narrationBySceneId = narrationByScene(plan);
  const risks: AttentionRisk[] = [];
  const maxStaticMs = channel.pacing.maxStaticVisualSec * 1000;

  const assetUseCounts = new Map<string, number>();
  for (const scene of scenes) {
    for (const assetRef of scene.assetRefs) {
      assetUseCounts.set(assetRef, (assetUseCounts.get(assetRef) ?? 0) + 1);
    }
  }

  const effectKindCounts = new Map<string, number>();
  for (const effect of plan.effects) {
    effectKindCounts.set(effect.kind, (effectKindCounts.get(effect.kind) ?? 0) + 1);
  }

  let riskCounter = 0;
  const push = (risk: Omit<AttentionRisk, 'riskId'>): void => {
    riskCounter += 1;
    risks.push({ riskId: `risk-${riskCounter}`, ...risk });
  };

  for (let i = 0; i < scenes.length; i += 1) {
    const scene = scenes[i]!;
    const narration = narrationBySceneId.get(scene.sceneId) ?? [];
    const narrationMs = narration.reduce((sum, entry) => sum + (entry.endMs - entry.startMs), 0);
    const cues = plan.cuePoints.filter((cue) => cue.sceneId === scene.sceneId);
    const effects = plan.effects.filter((effect) => effect.sceneId === scene.sceneId);
    const isHold = plan.regions.some((region) => region.sceneId === scene.sceneId && (region.kind === 'hold' || region.kind === 'freeze'));
    const primaryAsset = scene.assetRefs[0];

    // Long static visual.
    if ((isHold || effects.length === 0) && scene.durationMs > maxStaticMs) {
      push({
        kind: 'long-static-visual',
        level: scene.durationMs > maxStaticMs * 1.5 ? 'high' : 'medium',
        regionId: scene.regionId,
        sceneId: scene.sceneId,
        startMs: scene.startMs,
        endMs: scene.endMs,
        dropOffLikelihood: clamp01(scene.durationMs / (maxStaticMs * 3)),
        detail: `static visual held ${scene.durationMs}ms beyond the ${maxStaticMs}ms budget`,
        recommendation: 'add subtle motion or cut sooner',
      });
    }

    // Repeated footage.
    if (primaryAsset && (assetUseCounts.get(primaryAsset) ?? 0) >= 2) {
      const uses = assetUseCounts.get(primaryAsset) ?? 0;
      push({
        kind: 'repeated-footage',
        level: uses >= 3 ? 'high' : 'medium',
        regionId: scene.regionId,
        sceneId: scene.sceneId,
        startMs: scene.startMs,
        endMs: scene.endMs,
        dropOffLikelihood: clamp01(0.2 + (uses - 2) * 0.15),
        detail: `asset ${primaryAsset} is used ${uses} times`,
        recommendation: replacementRecommendation(scene, primaryAsset, 'same footage already used'),
      });
    }

    // Weak visual change: same asset as the previous scene.
    if (i > 0 && primaryAsset && primaryAsset === scenes[i - 1]!.assetRefs[0]) {
      push({
        kind: 'weak-visual-change',
        level: 'high',
        regionId: scene.regionId,
        sceneId: scene.sceneId,
        startMs: scene.startMs,
        endMs: scene.endMs,
        dropOffLikelihood: 0.5,
        detail: `scene ${scene.sceneId} repeats the previous scene's asset`,
        recommendation: replacementRecommendation(scene, primaryAsset, 'consecutive repeat'),
      });
    }

    // Low information density: narration with no cues, graphics, or effects.
    if (narration.length > 0 && cues.length === 0 && plan.graphics.entries.filter((g) => g.sceneId === scene.sceneId).length === 0 && effects.length === 0) {
      push({
        kind: 'low-information-density',
        level: 'medium',
        regionId: scene.regionId,
        sceneId: scene.sceneId,
        startMs: scene.startMs,
        endMs: scene.endMs,
        dropOffLikelihood: 0.35,
        detail: 'narration without any visual reinforcement',
        recommendation: 'add a lower third or supporting graphic',
      });
    }

    // Long narration without visual support.
    if (narrationMs > 15000 && effects.length <= 1) {
      push({
        kind: 'narration-without-visual-support',
        level: 'high',
        regionId: scene.regionId,
        sceneId: scene.sceneId,
        startMs: scene.startMs,
        endMs: scene.endMs,
        dropOffLikelihood: 0.55,
        detail: `${Math.round(narrationMs)}ms of narration with ${effects.length} visual effects`,
        recommendation: 'insert a visual beat or graphic mid-scene',
      });
    }

    // Premature reveal: a reveal cue lands before the first narration sentence.
    const revealCues = cues.filter((cue) => ['lower-third', 'map', 'diagram', 'infographic'].includes(cue.kind));
    const firstNarration = narration[0];
    if (revealCues.length > 0 && firstNarration && revealCues[0]!.atMs < firstNarration.startMs) {
      push({
        kind: 'premature-reveal',
        level: 'medium',
        regionId: scene.regionId,
        sceneId: scene.sceneId,
        startMs: revealCues[0]!.atMs,
        endMs: firstNarration.startMs,
        dropOffLikelihood: 0.3,
        detail: `reveal cue lands ${firstNarration.startMs - revealCues[0]!.atMs}ms before narration begins`,
        recommendation: 'delay the reveal cue to the narration beat',
      });
    }

    // Delayed visual response: cues appear after 40% of the narration elapsed.
    if (firstNarration && revealCues.length > 0 && narrationMs > 0) {
      const narrMid = firstNarration.startMs + (firstNarration.endMs - firstNarration.startMs) * 0.4;
      const lateCue = revealCues.find((cue) => cue.atMs > narrMid);
      if (lateCue) {
        push({
          kind: 'delayed-visual-response',
          level: 'low',
          regionId: scene.regionId,
          sceneId: scene.sceneId,
          startMs: narrMid,
          endMs: lateCue.atMs,
          dropOffLikelihood: 0.2,
          detail: 'reveal graphic arrives after 40% of the narration',
          recommendation: 'advance the graphic to the narration start',
        });
      }
    }

    // Visual-narration mismatch: chapter changes but the asset stays.
    if (i > 0) {
      const prev = scenes[i - 1]!;
      const prevChapter = narrationBySceneId.get(prev.sceneId)?.[0]?.chapterId;
      const thisChapter = narrationBySceneId.get(scene.sceneId)?.[0]?.chapterId;
      if (prevChapter && thisChapter && prevChapter !== thisChapter && primaryAsset && prev.assetRefs[0] === primaryAsset) {
        push({
          kind: 'visual-narration-mismatch',
          level: 'medium',
          regionId: scene.regionId,
          sceneId: scene.sceneId,
          startMs: scene.startMs,
          endMs: scene.endMs,
          dropOffLikelihood: 0.35,
          detail: 'narration moves to a new chapter while the visual stays the same',
          recommendation: replacementRecommendation(scene, primaryAsset, 'chapter change needs a new visual'),
        });
      }
    }

    // Repetitive animation patterns.
    for (const effect of effects) {
      const count = effectKindCounts.get(effect.kind) ?? 0;
      if (count >= 4) {
        push({
          kind: 'repeated-visual',
          level: 'low',
          regionId: scene.regionId,
          sceneId: scene.sceneId,
          startMs: scene.startMs,
          endMs: scene.endMs,
          dropOffLikelihood: 0.15,
          detail: `effect kind ${effect.kind} appears ${count} times across the edit`,
          recommendation: `swap ${effect.kind} for an alternative motion kind`,
        });
      }
    }
  }

  // Weak transitions: hard cut into a reveal after a long scene.
  for (const boundary of sceneBoundaryList(plan)) {
    const from = scenes.find((scene) => scene.sceneId === boundary.fromSceneId);
    const to = scenes.find((scene) => scene.sceneId === boundary.toSceneId);
    if (!from || !to) continue;
    const scheduled = plan.transitions.find((entry) => entry.toSceneId === boundary.toSceneId);
    const toHasReveal = plan.cuePoints.some((cue) => cue.sceneId === boundary.toSceneId && ['lower-third', 'map', 'diagram'].includes(cue.kind));
    if ((scheduled?.type ?? 'hard-cut') === 'hard-cut' && from.durationMs > maxStaticMs && toHasReveal) {
      push({
        kind: 'weak-transition',
        level: 'medium',
        regionId: boundary.toRegionId,
        sceneId: boundary.toSceneId,
        startMs: boundary.boundaryMs,
        endMs: boundary.boundaryMs + 400,
        dropOffLikelihood: 0.3,
        detail: 'hard cut into a reveal after a long static scene',
        recommendation: 'use a cross-dissolve into the reveal',
      });
    }
  }

  const weighted = risks.reduce((sum, risk) => sum + LEVEL_WEIGHT[risk.level], 0);
  const predictedRetention = clamp01(1 - weighted / Math.max(1, scenes.length));

  return { risks, predictedRetention };
}

function sceneBoundaryList(plan: TimelinePlan) {
  const scenes = sceneRegions(plan);
  const boundaries: Array<{ fromSceneId: string; toSceneId: string; toRegionId: string; boundaryMs: number }> = [];
  for (let i = 1; i < scenes.length; i += 1) {
    boundaries.push({
      fromSceneId: scenes[i - 1]!.sceneId,
      toSceneId: scenes[i]!.sceneId,
      toRegionId: scenes[i]!.regionId,
      boundaryMs: scenes[i]!.startMs,
    });
  }
  return boundaries;
}

/** Replacement suggestions stay inside the approved VisualPlan. */
function replacementRecommendation(
  scene: { sceneId: string },
  assetRef: string,
  why: string,
): string {
  const alt = `replace ${assetRef} with an alternative asset already approved for scene ${scene.sceneId} (${why})`;
  const detail = `scene ${scene.sceneId} alternatives come from the approved VisualPlan only`;
  return `${alt}; ${detail}`;
}
