import type { CreativeBlueprint, CreativeReview, ScriptReport } from '@cineflow/shared';
import { creativeBlueprintSchema } from '@cineflow/shared';
import { planEmotions } from '@cineflow/emotion';
import { planPacing } from '@cineflow/pacing';
import { planRetention } from '@cineflow/retention';
import { planTimeline } from '@cineflow/timeline';
import { evaluateCreative } from '@cineflow/creative-review';
import { reviseCreative, type RevisionPlans } from '@cineflow/revision';

/**
 * Creative Director. Makes creative decisions only: HOW the story is told,
 * never WHAT it says. Runs the emotion, pacing, retention, and timeline
 * planners, reviews the result, and revises until the blueprint passes.
 * The Creative Blueprint becomes the creative source of truth for every
 * later phase.
 */

export interface DirectorOptions {
  /** Review pass threshold 0..1, default 0.7. */
  threshold?: number;
  /** Max revision passes, default 3. */
  maxRevisions?: number;
}

export interface DirectorResult {
  blueprint: CreativeBlueprint;
  review: CreativeReview;
  revisions: number;
}

/** Run the full creative pipeline from a ScriptReport. */
export function direct(script: ScriptReport, options: DirectorOptions = {}): DirectorResult {
  const threshold = options.threshold ?? 0.7;
  const maxRevisions = options.maxRevisions ?? 3;

  const emotions = planEmotions(script);
  const pacing = planPacing(script, emotions);
  const retention = planRetention(script, pacing);

  const plans: RevisionPlans = { emotions, pacing };

  const initial = buildBlueprint(script, plans, retention);
  const result = reviseCreative({ blueprint: initial, plans }, {
    maxRevisions,
    evaluate: (blueprint, currentPlans) => {
      // the timeline and retention follow the plans, so recompute after revisions
      const revisedEmotions = currentPlans.emotions;
      const revisedPacing = currentPlans.pacing;
      const revisedRetention = planRetention(script, revisedPacing);
      const revised = { ...blueprint, emotionTimeline: [...revisedEmotions], retentionTimeline: [...revisedRetention], chapterEnergy: [...revisedPacing] };
      const review = evaluateCreative(script, {
        blueprint: revised,
        emotions: revisedEmotions,
        pacing: revisedPacing,
        retention: revisedRetention,
      });
      return { ...review, passed: review.scores.overall >= threshold, scores: { ...review.scores } };
    },
  });

  const finalTimeline = planTimeline(script, result.plans.emotions, result.plans.pacing);
  const finalBlueprint = creativeBlueprintSchema.parse({
    ...result.blueprint,
    emotionTimeline: [...result.plans.emotions],
    retentionTimeline: [...planRetention(script, result.plans.pacing)],
    chapterEnergy: [...result.plans.pacing],
    transitionPlan: buildTransitions(result.plans.emotions, finalTimeline),
    musicDirection: musicDirectionFor(script, result.blueprint.primaryEmotion),
    silencePlan: [...finalTimeline.flatMap((point) => point.silenceOpportunities)],
    visualDensityTargets: finalTimeline.map((point) => ({ chapterId: point.chapterId, density: point.visualDensity })),
    audienceJourney: buildJourney(result.blueprint.narrativeArc),
    creativeConfidence: Math.round(result.review.scores.overall * 100) / 100,
  });

  return { blueprint: finalBlueprint, review: result.review, revisions: result.revisions };
}

function buildBlueprint(script: ScriptReport, plans: RevisionPlans, retention: ReturnType<typeof planRetention>): CreativeBlueprint {
  const first = plans.emotions[0];
  const last = plans.emotions[plans.emotions.length - 1];
  return {
    schemaVersion: '1.0.0',
    scriptId: script.topic,
    openingEmotion: first?.primary ?? 'curiosity',
    primaryEmotion: 'wonder',
    secondaryEmotion: 'mystery',
    endingEmotion: last?.primary ?? 'satisfaction',
    narrativeArc: ['curiosity', 'discovery', 'escalation', 'reveal', 'reflection', 'resolution'],
    emotionTimeline: [...plans.emotions],
    retentionTimeline: [...retention],
    chapterEnergy: [...plans.pacing],
    revealPlan: {
      questions: [script.hook],
      mysteries: [],
      delayedReveals: buildDelayedReveals(script, plans.pacing),
      payoffs: [],
      conflict: [],
      resolution: last?.viewerExpectation ?? 'the closing takeaway',
    },
    transitionPlan: [],
    musicDirection: 'orchestral, rising into the reveal',
    silencePlan: [],
    visualDensityTargets: [],
    audienceJourney: ['curious'],
    creativeConfidence: 0.5,
  };
}

function buildDelayedReveals(script: ScriptReport, pacing: readonly { chapterId: string }[]) {
  const revealChapter = pacing[Math.floor(pacing.length * 0.65)]?.chapterId ?? pacing[0]?.chapterId ?? '';
  return [{ setup: script.hook, payoffChapterId: revealChapter }];
}

function buildTransitions(emotions: readonly { chapterId: string }[], timeline: readonly { transitionStyle: string }[]) {
  return emotions.slice(0, -1).map((emotion, index) => ({
    fromChapterId: emotion.chapterId,
    toChapterId: emotions[index + 1]!.chapterId,
    style: timeline[index]?.transitionStyle ?? 'cut',
  }));
}

function musicDirectionFor(script: ScriptReport, primary: string): string {
  const base = script.musicSuggestions[0] ?? 'ambient';
  return `${base}; ${primary} swells toward the reveal`;
}

function buildJourney(arc: readonly string[]): string[] {
  return arc.map((step) => step);
}
