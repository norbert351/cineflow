import type { EmotionalPoint, NarrativePlan, StoryBeat, StyleConfig } from '@cineflow/shared';

/**
 * Narrative planner. Turns story beats into an emotional curve, section
 * pacing, and an ordered information flow. The curve peaks at the hook and
 * the reveal, then resolves at the ending. Pacing favors short punchy
 * sentences at the hook and follows the style target elsewhere. Facts
 * always come from the report, never invented.
 */

/** Baseline intensity per beat type on a 0..1 scale. */
const BEAT_INTENSITY: Record<StoryBeat['type'], number> = {
  opening: 0.6,
  hook: 0.9,
  'curiosity-progression': 0.7,
  'emotional-pacing': 0.8,
  'information-flow': 0.5,
  reveal: 1.0,
  ending: 0.4,
  'call-to-action': 0.6,
};

/** Energy profile per beat type. */
const BEAT_ENERGY: Record<StoryBeat['type'], number> = {
  opening: 0.6,
  hook: 0.9,
  'curiosity-progression': 0.7,
  'emotional-pacing': 0.8,
  'information-flow': 0.5,
  reveal: 0.95,
  ending: 0.4,
  'call-to-action': 0.7,
};

/** Sentence bucket per beat type; hooks are punchy. */
const BEAT_SENTENCE: Record<StoryBeat['type'], 'short' | 'medium' | 'long'> = {
  opening: 'medium',
  hook: 'short',
  'curiosity-progression': 'medium',
  'emotional-pacing': 'short',
  'information-flow': 'medium',
  reveal: 'short',
  ending: 'medium',
  'call-to-action': 'medium',
};

/**
 * Build the narrative plan from story beats. The emotional curve follows
 * the beats in order with type-based intensities. Pacing marks the hook as
 * short and high energy; other sections follow the style target when a
 * style is given. Information flow is the ordered list of beat intents.
 */
export function planNarrative(beats: readonly StoryBeat[], style?: StyleConfig): NarrativePlan {
  const emotionalCurve: EmotionalPoint[] = beats.map((beat) => ({
    label: beat.label,
    intensity: BEAT_INTENSITY[beat.type],
  }));

  const pacing = beats.map((beat) => ({
    section: beat.label,
    sentenceLength: beat.type === 'hook' ? ('short' as const) : (style?.sentenceLength ?? BEAT_SENTENCE[beat.type]),
    energy: beat.type === 'hook' ? Math.max(BEAT_ENERGY[beat.type], style?.energy ?? 0.8) : BEAT_ENERGY[beat.type],
  }));

  // Information flow: beat intents in story order, deduped.
  const informationFlow: string[] = [];
  for (const beat of beats) {
    if (beat.intent && !informationFlow.includes(beat.intent)) {
      informationFlow.push(beat.intent);
    }
  }

  return { emotionalCurve, pacing, informationFlow };
}
