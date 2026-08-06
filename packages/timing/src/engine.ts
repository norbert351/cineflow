import type { TimingPoint } from '@cineflow/shared';

/**
 * Timing engine. Scene duration emerges from narration rhythm, emotion,
 * complexity, viewer attention, and reveal timing. Never fixed durations.
 */

export interface TimingContext {
  /** Words in the narration segment this scene covers. */
  narrationWords: number;
  /** Reading speed in words per minute. */
  readingSpeedWpm: number;
  energy: number;
  visualComplexity: number;
  revealStage: string;
  attentionCurve: 'rise' | 'hold' | 'peak' | 'settle' | 'rest';
}

/** Base narration time, then shaped by the attention curve and energy. */
export function sceneDurationSec(context: TimingContext): number {
  const narrationSec = (context.narrationWords / context.readingSpeedWpm) * 60;
  const curveFactor = {
    rise: 1.0,
    hold: 1.1,
    peak: 0.85,
    settle: 1.2,
    rest: 1.35,
  }[context.attentionCurve];

  // complex visuals need a beat longer; high energy moves faster
  const complexityFactor = 1 + (context.visualComplexity - 0.5) * 0.4;
  const energyFactor = 1 - (context.energy - 0.5) * 0.3;

  // reveals earn extra room to land
  const revealBonus = context.revealStage === 'climax' || context.revealStage === 'payoff' ? 1.25 : 1;

  return Math.max(3, Math.round(narrationSec * curveFactor * complexityFactor * energyFactor * revealBonus));
}

/** Derive the attention curve from energy and reveal stage. */
export function attentionCurveFor(energy: number, revealStage: string): TimingPoint['attentionCurve'] {
  if (revealStage === 'climax' || revealStage === 'payoff') return 'peak';
  if (energy >= 0.8) return 'rise';
  if (energy >= 0.5) return 'hold';
  if (revealStage === 'reflection' || revealStage === 'resolution') return 'rest';
  return 'settle';
}
