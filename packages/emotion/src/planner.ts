import type { Emotion, EmotionPoint, ScriptReport } from '@cineflow/shared';
import { EMOTIONS } from '@cineflow/shared';

/**
 * Emotion planner. Assigns each chapter a primary and secondary emotion,
 * energy, intensity, viewer expectation, and the emotion handed to the
 * next chapter. Driven by the script's emotional curve and the arc
 * position, never by external style choices.
 */

const ARC_EMOTIONS: Array<{ primary: Emotion; secondary: Emotion }> = [
  { primary: 'curiosity', secondary: 'mystery' },
  { primary: 'discovery', secondary: 'wonder' },
  { primary: 'escalation', secondary: 'tension' },
  { primary: 'awe', secondary: 'surprise' },
  { primary: 'reflection', secondary: 'empathy' },
  { primary: 'satisfaction', secondary: 'resolution' },
];

/** Map a script emotion label to a canonical Emotion. */
export function normalizeEmotion(label: string): Emotion {
  const key = label.trim().toLowerCase();
  const match = EMOTIONS.find((e) => key.includes(e));
  return match ?? 'curiosity';
}

export function planEmotions(report: ScriptReport): EmotionPoint[] {
  const chapters = report.narration;
  const scriptCurve = new Map(report.emotionalCurve.map((point) => [point.label.toLowerCase(), point.intensity]));

  return chapters.map((chapter, index) => {
    const position = chapters.length > 1 ? index / (chapters.length - 1) : 0;
    const arcIndex = Math.min(ARC_EMOTIONS.length - 1, Math.round(position * (ARC_EMOTIONS.length - 1)));
    const arc = ARC_EMOTIONS[arcIndex]!;
    const scriptIntensity = scriptCurve.get(chapter.title.toLowerCase()) ?? scriptCurve.get(`chapter ${index + 1}`) ?? 0.5;

    const primary = index === 0 ? 'curiosity' : arc.primary;
    const secondary = index === chapters.length - 1 ? 'satisfaction' : arc.secondary;

    return {
      chapterId: chapter.chapterId,
      primary,
      secondary,
      energy: energyFor(index, chapters.length, scriptIntensity),
      intensity: clamp01(0.5 + scriptIntensity * 0.4),
      viewerExpectation: expectationFor(index, chapters.length, primary),
      transitionEmotion: index === chapters.length - 1 ? 'resolution' : ARC_EMOTIONS[Math.min(arcIndex + 1, ARC_EMOTIONS.length - 1)]!.primary,
    };
  });
}

function energyFor(index: number, total: number, scriptIntensity: number): number {
  // gentle rise toward the reveal, settle at the ending
  const position = total > 1 ? index / (total - 1) : 0;
  const arcEnergy = 0.5 + Math.sin(Math.min(position, 0.8) * Math.PI * 0.8) * 0.3;
  return clamp01(arcEnergy * 0.7 + scriptIntensity * 0.3);
}

function expectationFor(index: number, total: number, primary: Emotion): string {
  if (index === 0) return 'the answer to the opening question';
  if (index === total - 1) return 'a satisfying close';
  switch (primary) {
    case 'tension':
    case 'escalation':
      return 'the stakes rising toward a reveal';
    case 'discovery':
    case 'wonder':
      return 'a deeper layer of the story';
    case 'reflection':
      return 'the meaning of what came before';
    default:
      return 'the next step of the story';
  }
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}
