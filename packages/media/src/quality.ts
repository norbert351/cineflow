import type { MediaItem, ProviderId, QualityProfile } from '@cineflow/shared';
import type { MediaMetadata } from './metadata.js';

/**
 * Quality scorer. Turns probe metadata plus provider signals into the
 * searchable quality profile. All dimensions are normalized 0..1 so later
 * ranking is comparable across providers. See docs/05-agent-specifications
 * asset selection scoring.
 */
export function scoreQuality(item: MediaItem, metadata: MediaMetadata | undefined, signals: { popularity?: number; relevance?: number } = {}): QualityProfile {
  const width = metadata?.width ?? item.width;
  const height = metadata?.height ?? item.height;
  const aspectRatio = width && height ? width / height : undefined;
  const orientation = aspectRatio === undefined ? undefined : aspectRatio > 1.2 ? 'landscape' : aspectRatio < 0.8 ? 'portrait' : 'square';
  const resolution = width && height ? width * height : undefined;

  // Resolution score: 1080p or above is a 1.0, 720p ~0.7, 480p ~0.4.
  const resolutionScore = resolution === undefined ? 0.5 : Math.min(1, resolution / (1920 * 1080));

  // Popularity from provider signals (views/downloads), 0..1.
  const popularity = clamp01(signals.popularity ?? item.score / 10);

  // Relevance defaults to the item score; tools overwrite after ranking.
  const visualRelevance = clamp01(signals.relevance ?? item.score / 10);

  const overallScore = clamp10(Math.round((resolutionScore * 3 + popularity * 3 + visualRelevance * 4) * 10) / 10);

  return {
    provider: item.provider,
    license: item.license,
    hash: item.hash ?? '',
    width,
    height,
    aspectRatio: aspectRatio ? Math.round(aspectRatio * 100) / 100 : undefined,
    orientation,
    resolution,
    sharpness: undefined,
    compression: undefined,
    noise: undefined,
    popularity,
    visualRelevance,
    overallScore,
  };
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function clamp10(value: number): number {
  return Math.min(10, Math.max(0, value));
}

export type { ProviderId };
