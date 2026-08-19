import type { EditorialBeat, OpeningAlignment, VisualPlan } from '@cineflow/shared';
import { clamp01 } from '@cineflow/edit-decisions';

/**
 * Opening alignment check. Before rendering, the editor verifies that the
 * FIRST visual directly supports the FIRST narration: the hook must not be
 * paired with unrelated establishing footage, a title card, or a logo
 * sequence. The check is explicit (checked/passed/issues) and its result
 * travels inside the EditPlan so QA can audit that it actually ran.
 */

export interface OpeningCheckInput {
  beats: EditorialBeat[];
  visualPlan?: VisualPlan;
  /** Hook window in ms; the hook narration must start inside it. */
  hookWindowMs?: number;
  /** The first meaningful visual change must land inside this window. */
  visualChangeWindowMs?: number;
  /** The actual hook narration text (falls back to the first beat's narrationRef). */
  hookNarrationText?: string;
}

const DEFAULT_HOOK_WINDOW_MS = 3000;
/** A static opening shot held past this reads as a slow introduction. */
const DEFAULT_VISUAL_CHANGE_WINDOW_MS = 8000;

/**
 * Run the opening alignment check. The first beat is the hook: its visual
 * purpose must be semantically tied to the narration (not generic), its shot
 * type must not be a passive establishing hold, and the second beat must
 * differ so the screen visibly changes inside the hook window.
 */
export function checkOpeningAlignment(input: OpeningCheckInput): OpeningAlignment {
  const beats = input.beats;
  const hookWindowMs = input.hookWindowMs ?? DEFAULT_HOOK_WINDOW_MS;
  const visualChangeWindowMs = input.visualChangeWindowMs ?? DEFAULT_VISUAL_CHANGE_WINDOW_MS;
  const issues: string[] = [];

  if (beats.length === 0) {
    return {
      checked: true,
      passed: false,
      detail: 'no editorial beats exist; the opening has nothing to show',
      issues: ['the edit plan has no beats, so the opening visual cannot support the hook'],
    };
  }

  const first = beats[0]!;
  const second = beats[1];
  const firstDuration = first.narrationEndMs - first.narrationStartMs;

  // The hook narration must start inside the hook window. A short lead-in is
  // normal; a long title card, logo sequence or unrelated establishing hold is
  // not. Anything past the window is a delayed hook.
  if (first.narrationStartMs > hookWindowMs) {
    issues.push(`the hook narration starts at ${first.narrationStartMs}ms, past the ${hookWindowMs}ms hook window; the opening visual should be locked to the hook, not delayed`);
  }

  // The first visual must be semantically tied to the hook narration. The
  // VisualPlan's narrationMatch for the first scene is the measurable proxy.
  // Scores may be 0-10 (contract) or 0-1 (convenience) — normalize to 0-10.
  let narrationMatch: number | null = null;
  const visualScene = input.visualPlan?.scenes.find((scene) => scene.sceneId === first.sceneId);
  if (visualScene && visualScene.selectedAssets.length > 0) {
    const scores = visualScene.selectedAssets
      .map((candidate) => candidate.score.narrationAlignment ?? candidate.score.narrationMatch)
      .filter((score): score is number => typeof score === 'number' && Number.isFinite(score))
      .map((score) => (score <= 1 ? score * 10 : score));
    narrationMatch = scores.length > 0 ? Math.max(...scores) : null;
  }
  if (narrationMatch !== null && narrationMatch < 5) {
    issues.push(`the first scene's asset scores ${narrationMatch}/10 on narration alignment; the opening visual does not support the hook (below the 5/10 floor)`);
  }

  // The first shot must be active, not a passive hold. Establishing shots are
  // acceptable only when the hook narration actually establishes the subject
  // (aesthetically or by scene purpose). Uses the real hook text when the
  // director supplied it; otherwise falls back to the beat's narrationRef.
  const passiveShots = ['wide', 'establishing', 'environmental'];
  const hookText = (input.hookNarrationText ?? first.narrationRef).toLowerCase();
  const storyPurpose = (first.storyPurpose ?? '').toLowerCase();
  const establishingIntent =
    hookText.includes('establish') ||
    /the (ocean|deep|world|universe|city|planet|sea)/.test(hookText) ||
    storyPurpose.includes('establish') ||
    storyPurpose.includes('setup') ||
    storyPurpose.includes('context');
  if (passiveShots.includes(first.shotType) && !establishingIntent) {
    issues.push(`the opening beat uses an ${first.shotType} shot while the hook demands a subject-driven visual; the opening reads as stock establishing footage`);
  }

  // The screen must visibly change inside the hook window: the first beat on a
  // DIFFERENT scene must differ from the opening beat in visual purpose or
  // shot type. Consecutive beats inside the same scene share the shot, so only
  // scene boundaries count as a visual change.
  let firstVisualChangeMs: number | undefined;
  const firstSceneChange = beats.find((beat) => beat.sceneId !== first.sceneId);
  if (firstSceneChange) {
    if (first.visualPurpose !== firstSceneChange.visualPurpose || first.shotType !== firstSceneChange.shotType) {
      firstVisualChangeMs = firstSceneChange.narrationStartMs;
      if (firstSceneChange.narrationStartMs > visualChangeWindowMs) {
        issues.push(`the first meaningful visual change occurs at ${firstSceneChange.narrationStartMs}ms, past the ${visualChangeWindowMs}ms window; the opening shot holds too long`);
      }
    } else {
      issues.push(`the opening scene and the next scene share a visual purpose and shot type; the opening holds one image while the hook plays`);
    }
  } else {
    issues.push('the opening has only one scene; a hook needs at least a visual follow-through');
  }

  if (firstDuration > visualChangeWindowMs && !second) {
    issues.push(`the opening beat holds for ${firstDuration}ms without a visual change; the hook drags`);
  }

  const passed = issues.length === 0;
  return {
    checked: true,
    passed,
    firstVisualChangeMs,
    hookNarrationStartMs: first.narrationStartMs,
    hookNarrationText: input.hookNarrationText ?? first.narrationRef,
    firstBeatVisualPurpose: first.visualPurpose,
    detail: passed
      ? `opening passes: hook narration at ${first.narrationStartMs}ms is supported by a ${first.shotType} shot with narration alignment ${narrationMatch === null ? 'unmeasured' : narrationMatch + '/10'}`
      : `opening fails: ${issues[0]}`,
    issues,
  };
}

/** Opening strength proxy used by the boredom detector (0..1). */
export function openingStrengthOf(beats: EditorialBeat[]): number {
  if (beats.length === 0) return 0;
  const first = beats[0]!;
  const second = beats[1];
  if (!second) return clamp01(first.retentionImportance);
  const distinct = first.visualPurpose !== second.visualPurpose || first.shotType !== second.shotType;
  return clamp01(0.6 * first.retentionImportance + 0.4 * (distinct ? 1 : 0));
}
