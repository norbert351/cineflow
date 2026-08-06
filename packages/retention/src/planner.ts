import type { PacingPoint, RetentionRiskPoint, ScriptReport } from '@cineflow/shared';

/**
 * Retention planner. Predicts where viewers may leave: slow sections,
 * information overload, weak transitions, low curiosity, long
 * explanations. Flags risks and recommends fixes before production.
 */

const OVERLOAD_HINTS = ['however', 'furthermore', 'moreover', 'additionally', 'consequently', 'in addition', 'as a result', 'meanwhile'];
const SLOW_HINTS = ['background', 'context', 'history', 'overview', 'introduction', 'summary'];

export function planRetention(report: ScriptReport, pacing: readonly PacingPoint[]): RetentionRiskPoint[] {
  const risks: RetentionRiskPoint[] = [];
  const chapters = report.narration;

  chapters.forEach((chapter, index) => {
    const chapterPacing = pacing.find((p) => p.chapterId === chapter.chapterId);
    const text = chapter.paragraphs.map((p) => p.text).join(' ').toLowerCase();
    const score = riskScore(chapter, index, chapters.length, text, chapterPacing);

    if (score >= 0.5) {
      risks.push({
        chapterId: chapter.chapterId,
        risk: score >= 0.7 ? 'high' : 'medium',
        predictedDropOff: Math.round(score * 100) / 100,
        reason: riskReason(text, chapterPacing, index),
        recommendation: riskRecommendation(text, chapterPacing, index, chapters.length),
      });
    }
  });

  return risks;
}

function riskScore(
  chapter: { chapterId: string; title: string; paragraphs: { text: string }[] },
  index: number,
  total: number,
  text: string,
  pacing?: PacingPoint,
): number {
  let score = 0.3;

  // middle chapters are prime drop-off territory
  const position = total > 1 ? index / (total - 1) : 0;
  if (position > 0.25 && position < 0.75) score += 0.1;

  // slow pacing raises risk unless it is an intentional breathing chapter
  if (pacing?.mode === 'slow') score += 0.15;
  if (pacing?.mode === 'fast') score -= 0.1;

  // information overload
  const overloadHits = OVERLOAD_HINTS.filter((h) => text.includes(h)).length;
  score += Math.min(overloadHits, 3) * 0.08;

  // long explanations: many words per paragraph
  const words = text.split(/\s+/).length;
  if (chapter.paragraphs.length > 0 && words / chapter.paragraphs.length > 40) score += 0.12;

  // low curiosity: title contains dull words
  const title = chapter.title.toLowerCase();
  if (SLOW_HINTS.some((h) => title.includes(h))) score += 0.1;

  return clamp01(score);
}

function riskReason(text: string, pacing: PacingPoint | undefined, index: number): string {
  if (pacing?.mode === 'slow') return 'slow pacing in this chapter risks losing impatient viewers';
  const overloadHits = OVERLOAD_HINTS.filter((h) => text.includes(h)).length;
  if (overloadHits >= 2) return 'dense connective language creates information overload';
  if (index === 0) return 'opening must earn continued attention';
  return 'mid-video section without a new question or payoff';
}

function riskRecommendation(text: string, pacing: PacingPoint | undefined, index: number, total: number): string {
  if (pacing?.mode === 'slow') return 'tighten the segment or insert a visual change to lift energy';
  const overloadHits = OVERLOAD_HINTS.filter((h) => text.includes(h)).length;
  if (overloadHits >= 2) return 'split the explanation and add a concrete example or question';
  if (index === 0) return 'strengthen the hook and state the payoff early';
  if (index === total - 1) return 'compress the wrap-up into one clear takeaway';
  return 'open the chapter with a question to renew curiosity';
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}
