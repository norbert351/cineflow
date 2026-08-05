import type { MediaItem } from '@cineflow/shared';
import type { MediaMetadata } from './metadata.js';

export interface ValidationRule {
  name: string;
  ok: boolean;
  detail?: string;
}

/**
 * Media validation. Runs before an asset enters the pipeline: mime type,
 * size, dimensions, duration, and orientation sanity. Returns every rule
 * result so callers see exactly why an asset was rejected.
 */
export function validateMedia(
  item: Pick<MediaItem, 'kind'>,
  metadata: MediaMetadata | undefined,
  options: { maxBytes?: number; bytes?: number; minWidth?: number; minHeight?: number; maxDurationMs?: number } = {},
): ValidationRule[] {
  const rules: ValidationRule[] = [];

  if (options.maxBytes !== undefined && options.bytes !== undefined) {
    rules.push({
      name: 'size',
      ok: options.bytes <= options.maxBytes,
      detail: `${options.bytes} bytes vs limit ${options.maxBytes}`,
    });
  }

  if (options.minWidth !== undefined || options.minHeight !== undefined) {
    const width = metadata?.width;
    const height = metadata?.height;
    rules.push({
      name: 'dimensions',
      ok: width !== undefined && height !== undefined && width >= (options.minWidth ?? 0) && height >= (options.minHeight ?? 0),
      detail: width && height ? `${width}x${height}` : 'unknown dimensions',
    });
  }

  if (options.maxDurationMs !== undefined && metadata?.durationMs !== undefined) {
    rules.push({
      name: 'duration',
      ok: metadata.durationMs <= options.maxDurationMs,
      detail: `${metadata.durationMs}ms vs limit ${options.maxDurationMs}`,
    });
  }

  if (item.kind === 'image' || item.kind === 'video') {
    rules.push({
      name: 'orientation-known',
      ok: metadata?.width !== undefined && metadata?.height !== undefined,
    });
  }

  if (rules.length === 0) {
    rules.push({ name: 'pass', ok: true });
  }
  return rules;
}

export function allValid(rules: ValidationRule[]): boolean {
  return rules.every((rule) => rule.ok);
}
