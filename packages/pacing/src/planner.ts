import type { EmotionPoint, PacingPoint, ScriptReport } from '@cineflow/shared';

/**
 * Pacing planner. Sets a pacing mode, energy, sentence length, and density
 * per chapter. The reveal carries the fastest pacing; openings and closings
 * breathe. Driven by the emotion plan so pacing never contradicts emotion.
 */

export function planPacing(report: ScriptReport, emotions: readonly EmotionPoint[]): PacingPoint[] {
  return emotions.map((emotion, index) => {
    const total = emotions.length;
    const mode = modeFor(index, total, emotion.primary);
    return {
      chapterId: emotion.chapterId,
      mode,
      energy: emotion.energy,
      sentenceLength: sentenceLengthFor(mode),
      density: densityFor(index, total, mode),
    };
  });
}

function modeFor(index: number, total: number, primary: EmotionPoint['primary']): PacingPoint['mode'] {
  if (primary === 'escalation' || primary === 'tension') return 'fast';
  if (primary === 'discovery' || primary === 'awe') return 'brisk';
  if (primary === 'reflection' || primary === 'satisfaction') return 'slow';
  if (index === 0) return 'steady';
  return 'steady';
}

function sentenceLengthFor(mode: PacingPoint['mode']): 'short' | 'medium' | 'long' {
  switch (mode) {
    case 'fast':
      return 'short';
    case 'brisk':
      return 'medium';
    case 'slow':
      return 'long';
    default:
      return 'medium';
  }
}

function densityFor(index: number, total: number, mode: PacingPoint['mode']): number {
  const base = mode === 'fast' ? 0.8 : mode === 'brisk' ? 0.65 : mode === 'slow' ? 0.35 : 0.5;
  // middle chapters carry more information density
  const position = total > 1 ? index / (total - 1) : 0;
  const middleBump = Math.sin(position * Math.PI) * 0.15;
  return clamp01(base + middleBump);
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}
