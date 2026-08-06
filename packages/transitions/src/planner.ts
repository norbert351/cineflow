import type { SceneTransition } from '@cineflow/shared';
import { SCENE_TRANSITIONS } from '@cineflow/shared';

/**
 * Transition planner. Transitions follow the story: hard cuts for rhythm,
 * match cuts between similar shapes, fades for time passage, holds for
 * reveals. Never random.
 */

export interface TransitionContext {
  fromEmotion: string;
  toEmotion: string;
  fromRevealStage: string;
  toRevealStage: string;
  fromTimeOfDay: string;
  toTimeOfDay: string;
  fromLocation: string;
  toLocation: string;
  silence: boolean;
}

export function chooseTransition(context: TransitionContext): SceneTransition {
  const fromReveal = context.fromRevealStage.toLowerCase();
  const toReveal = context.toRevealStage.toLowerCase();
  const fromEmotion = context.fromEmotion.toLowerCase();
  const toEmotion = context.toEmotion.toLowerCase();

  // climax to payoff: the reveal lands on a hold
  if (fromReveal === 'climax' && toReveal === 'payoff') {
    return context.silence ? 'hold' : 'hard-cut';
  }

  // time passage: fade or cross dissolve
  if (fromReveal === 'resolution' || fromReveal === 'reflection') {
    return 'fade';
  }

  // day to night or location change: cross dissolve (before emotion rules)
  if (context.fromTimeOfDay !== context.toTimeOfDay || context.fromLocation !== context.toLocation) {
    return 'cross-dissolve';
  }

  // same emotion, same location: invisible continuity
  if (fromEmotion === toEmotion) {
    return 'invisible-cut';
  }

  // tension escalation: whip cuts
  if (fromEmotion === 'tension' || toEmotion === 'escalation') {
    return 'whip';
  }

  // curiosity to discovery: match cut invites the answer
  if (fromEmotion === 'curiosity' && (toEmotion === 'discovery' || toEmotion === 'wonder')) {
    return 'match-cut';
  }
  // audio-first: J cuts bring the next scene's sound early
  if (toEmotion === 'surprise' || toEmotion === 'awe') {
    return 'j-cut';
  }

  // dialogue continuation: L cuts
  if (toEmotion === 'empathy' || toEmotion === 'reflection') {
    return 'l-cut';
  }

  // graphic similarity
  if (graphicMatch(fromEmotion, toEmotion)) {
    return 'graphic-match';
  }

  // default: hard cut
  return 'hard-cut';
}

function graphicMatch(from: string, to: string): boolean {
  const shared = from.split(/[\s-]+/).filter((w) => to.includes(w) && w.length > 3);
  return shared.length > 0;
}

export { SCENE_TRANSITIONS };
