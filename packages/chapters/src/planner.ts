import type { ChapterPlan, ResearchReport, StoryBeat } from '@cineflow/shared';

/**
 * Chapter planner. Creates logical chapters from the research report and
 * story beats. Each chapter carries a goal, key facts, visual
 * opportunities, narration goal, emotional objective, expected duration,
 * and a transition into the next chapter. Facts are drawn only from the
 * report; the planner never invents content.
 */

export interface ChapterOptions {
  /** Target total duration in seconds; chapters split it by weight. */
  targetDurationSec: number;
}

/** Chapter titles fall back to suggested chapters from research. */
function titlesFrom(report: ResearchReport): string[] {
  if (report.suggestedChapters.length > 0) return report.suggestedChapters;
  if (report.timeline.length >= 3) {
    return report.timeline.map((t) => t.label);
  }
  return ['The Beginning', 'The Turning Point', 'The Meaning'];
}

/**
 * Build chapter plans. Chapters follow the report's suggested chapters
 * when available, otherwise the timeline. Key facts and visual
 * opportunities are assigned round-robin so every chapter stays grounded
 * in the research.
 */
export function planChapters(report: ResearchReport, beats: readonly StoryBeat[], options: ChapterOptions): ChapterPlan[] {
  const titles = titlesFrom(report);
  const facts = report.importantFacts.length > 0 ? report.importantFacts : report.interestingFacts;
  const visuals = report.visualOpportunities;

  const weights = titles.map((title, index) => weightFor(index, titles.length, report));
  const weightTotal = weights.reduce((a, b) => a + b, 0) || 1;

  return titles.map((title, index) => {
    const factSlice = facts.filter((_, i) => i % titles.length === index).slice(0, 4);
    const visualSlice = visuals.filter((_, i) => i % titles.length === index).slice(0, 3);
    const beat = beats[index] ?? beats[beats.length - 1];

    return {
      id: `chapter-${index + 1}`,
      title,
      goal: beat?.intent ?? `Explore ${title}`,
      keyFacts: factSlice.map((f) => f.id).filter(Boolean),
      visualOpportunities: visualSlice.map((v) => v.subject),
      narrationGoal: `Narrate ${title} from the research`,
      emotionalObjective: emotionalFor(index, titles.length),
      expectedDurationSec: Math.round((options.targetDurationSec * (weights[index] ?? 1)) / weightTotal),
      transition: index < titles.length - 1 ? `From there, we move into ${titles[index + 1] ?? ''}.` : 'And that brings us to the end.',
    };
  });
}

/** Chapter weight: opening and close lighter, middle chapters heavier. */
function weightFor(index: number, total: number, _report: ResearchReport): number {
  if (total <= 1) return 1;
  const middle = Math.floor(total / 2);
  const distanceFromMiddle = Math.abs(index - middle);
  return Math.max(1, 2.5 - distanceFromMiddle * 0.4);
}

function emotionalFor(index: number, total: number): string {
  if (index === 0) return 'curiosity';
  if (index === total - 1) return 'resolution';
  return 'engagement';
}
