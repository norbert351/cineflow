import type { ChannelConfig, SceneShot, VisualStyle } from '@cineflow/shared';

/**
 * Visual style resolution. The channel tone maps to a canonical visual
 * style, with scene-level overrides for diagram, map, and archival content.
 * Mirrors the Phase 5 style resolution: aliases first, then longest
 * canonical match, then a deterministic default.
 */

const STYLE_ALIASES: Array<[string, VisualStyle]> = [
  ['documentary', 'documentary'],
  ['education', 'educational'],
  ['news', 'editorial'],
  ['finance', 'technical'],
  ['tech', 'technical'],
  ['storytelling', 'cinematic'],
  ['podcast', 'cinematic'],
  ['entertainment', 'cinematic'],
  ['historical', 'archival'],
  ['curiosity', 'atmospheric'],
];

const DEFAULT_STYLE: VisualStyle = 'cinematic';

export function styleForChannel(toneStyle: string): VisualStyle {
  const normalized = toneStyle.toLowerCase();
  for (const [needle, style] of STYLE_ALIASES) {
    if (normalized.includes(needle)) return style;
  }
  return DEFAULT_STYLE;
}

/** Scene-level style, honoring diagram, map, and period content. */
export function styleForScene(scene: SceneShot, channel: ChannelConfig): VisualStyle {
  if (scene.requiredVisualType === 'map' || scene.requiredVisualType === 'diagram') return 'technical';
  if (scene.requiredVisualType === 'archive' || scene.historicalPeriod) return 'archival';
  return styleForChannel(channel.tone.style);
}
