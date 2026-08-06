import type { Persona, StyleConfig } from '@cineflow/shared';
import { getStyle } from '@cineflow/style';

/**
 * Channel personas. A persona is derived from configuration: the channel
 * defines voice, tone, sentence length, vocabulary, humor, energy,
 * rhythm, and curiosity level. The style config provides the base; channel
 * overrides win. Nothing is hardcoded here.
 */

export interface PersonaSource {
  channelId?: string;
  voice?: string;
  tone?: string;
  sentenceLength?: StyleConfig['sentenceLength'];
  vocabulary?: StyleConfig['vocabulary'];
  humor?: number;
  energy?: number;
  narrativeRhythm?: StyleConfig['rhythm'];
  curiosityLevel?: number;
}

/** Build a persona from a style id plus optional channel overrides. */
export function buildPersona(styleId: StyleConfig['id'], source: PersonaSource): Persona {
  const base = getStyle(styleId as Parameters<typeof getStyle>[0]);
  return {
    channelId: source.channelId ?? styleId,
    voice: source.voice ?? `${base.name} voice`,
    tone: source.tone ?? base.tone,
    sentenceLength: source.sentenceLength ?? base.sentenceLength,
    vocabulary: source.vocabulary ?? base.vocabulary,
    humor: clamp01(source.humor ?? base.humor),
    energy: clamp01(source.energy ?? base.energy),
    narrativeRhythm: source.narrativeRhythm ?? base.rhythm,
    curiosityLevel: clamp01(source.curiosityLevel ?? base.curiosity),
  };
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}
