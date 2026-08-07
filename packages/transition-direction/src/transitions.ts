import type { SceneTransition, TimelinePlan, TransitionDecision, TransitionMap } from '@cineflow/shared';
import { sceneBoundaries } from '@cineflow/edit-decisions';

/**
 * Transition Director. Transitions must serve the story: simple cuts are the
 * default, dissolves and fades mark chapter boundaries, and whip and match
 * cuts are reserved for scenes whose motion supports them. Repetitive
 * transition patterns are broken by alternating variants.
 */

export const TRANSITION_DURATION_MS: Record<SceneTransition, number> = {
  'hard-cut': 0,
  'match-cut': 0,
  'l-cut': 0,
  'j-cut': 0,
  fade: 500,
  'cross-dissolve': 600,
  whip: 400,
  'graphic-match': 300,
  'invisible-cut': 100,
  hold: 0,
  silence: 0,
};

const NON_CUT_TRANSITIONS: SceneTransition[] = ['fade', 'cross-dissolve', 'whip', 'graphic-match'];
const VARIANT_ALTERNATES: Record<string, SceneTransition> = {
  fade: 'cross-dissolve',
  'cross-dissolve': 'fade',
  whip: 'graphic-match',
  'graphic-match': 'whip',
};

export function directTransitions(plan: TimelinePlan): TransitionMap {
  const boundaries = sceneBoundaries(plan);
  const narrationChapterByScene = new Map<string, string>();
  for (const entry of plan.synchronization.narration) {
    narrationChapterByScene.set(entry.sceneId, entry.chapterId);
  }

  const effectsByScene = new Map<string, string[]>();
  for (const effect of plan.effects) {
    effectsByScene.set(effect.sceneId, [...(effectsByScene.get(effect.sceneId) ?? []), effect.kind]);
  }

  const entries: TransitionDecision[] = [];
  const typeCounts = new Map<string, number>();

  for (const boundary of boundaries) {
    const scheduled = plan.transitions.find((entry) => entry.toSceneId === boundary.toSceneId);
    const fromChapter = narrationChapterByScene.get(boundary.fromSceneId);
    const toChapter = narrationChapterByScene.get(boundary.toSceneId);
    const chapterBoundary = fromChapter !== undefined && toChapter !== undefined && fromChapter !== toChapter;
    const fromEffects = effectsByScene.get(boundary.fromSceneId) ?? [];
    const toEffects = effectsByScene.get(boundary.toSceneId) ?? [];
    const motionAligned = fromEffects.some((kind) => kind === 'zoom' || kind === 'pan') && toEffects.some((kind) => kind === 'zoom' || kind === 'pan');

    let type: SceneTransition;
    let reason: string;
    let confidence: number;

    if (chapterBoundary) {
      type = 'cross-dissolve';
      reason = 'chapter boundary deserves a soft dissolve';
      confidence = 0.85;
    } else if (scheduled && scheduled.type !== 'hard-cut' && motionAligned) {
      type = scheduled.type;
      reason = `keep the scheduled ${scheduled.type}; adjacent scenes share motion direction`;
      confidence = 0.8;
    } else if (motionAligned) {
      type = 'whip';
      reason = 'adjacent scenes move together, a whip sells the cut';
      confidence = 0.7;
    } else if (scheduled && NON_CUT_TRANSITIONS.includes(scheduled.type)) {
      type = 'cross-dissolve';
      reason = 'soften the boundary without over-cutting';
      confidence = 0.75;
    } else {
      type = 'hard-cut';
      reason = 'continuous narration needs a simple cut';
      confidence = 0.95;
    }

    // Break repetitive patterns: alternate a repeated non-cut type.
    const priorCount = typeCounts.get(type) ?? 0;
    if (priorCount >= 2 && type !== 'hard-cut') {
      const alternate = VARIANT_ALTERNATES[type] ?? 'cross-dissolve';
      typeCounts.set(type, priorCount + 1);
      typeCounts.set(alternate, (typeCounts.get(alternate) ?? 0) + 1);
      type = alternate;
      reason = `${reason} (pattern variant ${priorCount + 1}: alternating to avoid repetition)`;
      confidence = Math.max(0.5, confidence - 0.1);
    } else {
      typeCounts.set(type, priorCount + 1);
    }

    const patternVariant = (typeCounts.get(type) ?? 1) - 1;
    const durationMs = TRANSITION_DURATION_MS[type];
    entries.push({
      transitionId: `transition-${boundary.fromSceneId}-to-${boundary.toSceneId}`,
      regionId: boundary.toRegionId,
      fromSceneId: boundary.fromSceneId,
      toSceneId: boundary.toSceneId,
      type,
      durationMs,
      reason,
      confidence,
      patternVariant,
    });
  }

  return { entries };
}
