import type { CreativeBlueprint, CreativeReview, EmotionPoint, PacingPoint } from '@cineflow/shared';

/**
 * Creative revision loop. When the review falls below threshold, apply
 * targeted creative revisions: hook, emotion, transitions, reveal timing,
 * ending. Never touches factual content.
 */

export interface RevisionOptions {
  maxRevisions?: number;
  evaluate: (blueprint: CreativeBlueprint, plans: RevisionPlans) => CreativeReview;
}

export interface RevisionPlans {
  emotions: readonly EmotionPoint[];
  pacing: readonly PacingPoint[];
}

export interface RevisionResult {
  blueprint: CreativeBlueprint;
  plans: RevisionPlans;
  review: CreativeReview;
  revisions: number;
}

export interface RevisionContext {
  blueprint: CreativeBlueprint;
  plans: RevisionPlans;
}

/** Apply one revision pass to the weakest review dimension. */
export function applyCreativeRevision(context: RevisionContext, review: CreativeReview): RevisionContext {
  const { blueprint, plans } = context;
  const weakest = weakestMetric(review);
  switch (weakest) {
    case 'curiosity':
      return { ...context, blueprint: strengthenHook(blueprint) };
    case 'revealTiming':
      return { ...context, blueprint: retimeReveal(blueprint, plans.pacing) };
    case 'endingSatisfaction':
      return { ...context, blueprint: strengthenEnding(blueprint) };
    case 'emotionalConsistency':
      return { ...context, plans: smoothEmotions(plans) };
    default:
      return context;
  }
}

/** Run the revision loop, bounded by maxRevisions. */
export function reviseCreative(
  initial: RevisionContext,
  options: RevisionOptions,
): RevisionResult {
  const maxRevisions = options.maxRevisions ?? 3;
  let context = initial;
  let review = options.evaluate(initial.blueprint, initial.plans);
  let revisions = 0;

  while (!review.passed && revisions < maxRevisions) {
    context = applyCreativeRevision(context, review);
    review = options.evaluate(context.blueprint, context.plans);
    revisions += 1;
  }

  return {
    blueprint: context.blueprint,
    plans: context.plans,
    review: { ...review, revision: revisions },
    revisions,
  };
}

function weakestMetric(review: CreativeReview): string {
  const entries = Object.entries(review.scores).filter(([key]) => key !== 'overall');
  return entries.sort((a, b) => a[1] - b[1])[0]?.[0] ?? 'curiosity';
}

function strengthenHook(blueprint: CreativeBlueprint): CreativeBlueprint {
  const questions = blueprint.revealPlan.questions;
  const updated = questions.length > 0 ? questions : ['What is the one fact that changes everything?'];
  return {
    ...blueprint,
    openingEmotion: 'curiosity',
    revealPlan: { ...blueprint.revealPlan, questions: updated },
  };
}

function retimeReveal(blueprint: CreativeBlueprint, pacing: readonly PacingPoint[]): CreativeBlueprint {
  const total = pacing.length;
  const target = total > 1 ? pacing[Math.floor(total * 0.65)]!.chapterId : pacing[0]?.chapterId ?? '';
  return {
    ...blueprint,
    revealPlan: {
      ...blueprint.revealPlan,
      delayedReveals: blueprint.revealPlan.delayedReveals.map((r) => ({ ...r, payoffChapterId: target })),
    },
  };
}

function strengthenEnding(blueprint: CreativeBlueprint): CreativeBlueprint {
  return {
    ...blueprint,
    endingEmotion: 'satisfaction',
    narrativeArc: [...blueprint.narrativeArc.filter((step) => step !== 'resolution'), 'resolution'],
  };
}

function smoothEmotions(plans: RevisionPlans): RevisionPlans {
  const emotions = plans.emotions.map((point, index) => {
    if (index === 0 || index === plans.emotions.length - 1) return point;
    const prev = plans.emotions[index - 1]!;
    const next = plans.emotions[index + 1]!;
    const smoothed = (prev.energy + point.energy + next.energy) / 3;
    return { ...point, energy: clamp01(smoothed) };
  });
  return { ...plans, emotions };
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}
