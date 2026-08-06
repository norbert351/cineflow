import type { EmotionPoint, PacingPoint, ScriptReport, TimelinePoint, TransitionStyle } from '@cineflow/shared';

/**
 * Timeline planner. Builds the pre-scene timeline: every chapter gets a
 * target duration, energy, pacing, visual density, music intensity,
 * transition style, and silence opportunities. No scenes exist yet; this
 * is the skeleton the Scene Planner must honor.
 */

const TRANSITION_FOR: Record<EmotionPoint['primary'], TransitionStyle> = {
  curiosity: 'cut',
  mystery: 'slow-fade',
  surprise: 'jump-cut',
  anticipation: 'crossfade',
  tension: 'match-cut',
  discovery: 'crossfade',
  escalation: 'match-cut',
  awe: 'slow-fade',
  empathy: 'crossfade',
  hope: 'crossfade',
  reflection: 'slow-fade',
  satisfaction: 'slow-fade',
  resolution: 'slow-fade',
  wonder: 'crossfade',
};

export function planTimeline(report: ScriptReport, emotions: readonly EmotionPoint[], pacing: readonly PacingPoint[]): TimelinePoint[] {
  const duration = report.estimatedDurationSec;
  const pacingById = new Map(pacing.map((p) => [p.chapterId, p]));
  const total = emotions.length;

  // normalize raw curve weights so the timeline sums to the target
  const rawShares = emotions.map((_, index) => durationShare(index, total));
  const rawSum = rawShares.reduce((a, b) => a + b, 0);

  return emotions.map((emotion, index) => {
    const pacingPoint = pacingById.get(emotion.chapterId);
    const share = rawSum > 0 ? rawShares[index]! / rawSum : 1 / total;
    return {
      chapterId: emotion.chapterId,
      targetDurationSec: Math.max(20, Math.round(duration * share)),
      energy: emotion.energy,
      pacing: pacingPoint?.mode ?? 'steady',
      visualDensity: visualDensityFor(emotion.primary, pacingPoint?.mode ?? 'steady'),
      musicIntensity: musicIntensityFor(emotion.primary, emotion.energy),
      transitionStyle: transitionFor(emotion, index, total),
      silenceOpportunities: silenceFor(emotion, index, total),
    };
  });
}

function durationShare(index: number, total: number): number {
  // openings and endings are shorter; the middle carries the weight
  const position = total > 1 ? index / (total - 1) : 0;
  const curve = 0.5 + Math.sin(position * Math.PI) * 0.5;
  return clamp01(curve) / total;
}

function visualDensityFor(primary: EmotionPoint['primary'], mode: PacingPoint['mode']): number {
  const base = mode === 'fast' ? 0.8 : mode === 'brisk' ? 0.7 : mode === 'slow' ? 0.4 : 0.55;
  if (primary === 'awe' || primary === 'escalation') return clamp01(base + 0.15);
  return base;
}

function musicIntensityFor(primary: EmotionPoint['primary'], energy: number): number {
  const base = energy;
  if (primary === 'tension' || primary === 'escalation') return clamp01(base + 0.15);
  if (primary === 'reflection' || primary === 'resolution') return clamp01(base - 0.2);
  return base;
}

function transitionFor(emotion: EmotionPoint, index: number, total: number): TransitionStyle {
  // the final transition fades out; the reveal uses a match-cut
  if (index === total - 1) return 'slow-fade';
  if (emotion.primary === 'escalation') return 'match-cut';
  return TRANSITION_FOR[emotion.primary];
}

function silenceFor(emotion: EmotionPoint, index: number, total: number): string[] {
  const beats: string[] = [];
  if (emotion.primary === 'awe' || emotion.primary === 'surprise' || emotion.primary === 'escalation') {
    beats.push('one beat of silence after the reveal');
  }
  if (emotion.primary === 'reflection' && index === total - 1) {
    beats.push('pause before the closing line');
  }
  return beats;
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}
