import type { LayerDefinition, Track } from '@cineflow/shared';
import type { SequencePlan } from '@cineflow/sequencing';

/**
 * Layer engine. Builds the reusable timeline layer stack — video, overlay,
 * mask, camera motion, captions, graphics, metadata, and audio layers — each
 * with start, end, priority, visibility, opacity, blend mode, track, and
 * dependencies. Layers are definitions only; nothing is composited here.
 */

export interface LayerStackInput {
  sequence: SequencePlan;
}

export function buildStandardTracks(): Track[] {
  const kinds = [
    'video',
    'audio',
    'voiceover',
    'music',
    'sfx',
    'caption',
    'graphics',
    'overlay',
    'mask',
    'camera-motion',
    'metadata',
  ] as const;
  const pluralIds: Record<(typeof kinds)[number], string> = {
    video: 'video-1',
    audio: 'audio-1',
    voiceover: 'voiceover-1',
    music: 'music-1',
    sfx: 'sfx-1',
    caption: 'captions-1',
    graphics: 'graphics-1',
    overlay: 'overlay-1',
    mask: 'mask-1',
    'camera-motion': 'camera-motion-1',
    metadata: 'metadata-1',
  };
  return kinds.map((kind, index) => ({
    id: pluralIds[kind],
    kind,
    name: `${kind} 1`,
    index,
    visible: true,
    locked: false,
    muted: false,
  }));
}

/**
 * Builds the standard layer stack for the whole timeline. Video layers sit at
 * the bottom, captions and graphics above them, metadata on top; audio layers
 * form their own sub-stack with the mix bus at the bottom.
 */
export function buildLayerStack(input: LayerStackInput): LayerDefinition[] {
  const { totalDurationMs } = input.sequence;

  return [
    // Video stack
    layer('video-base', 'video', 'video-1', 0, totalDurationMs, 0, { blendMode: 'normal' }),
    layer('camera-motion', 'camera-motion', 'camera-motion-1', 0, totalDurationMs, 1, { dependencies: ['video-base'] }),
    layer('overlay-base', 'overlay', 'overlay-1', 0, totalDurationMs, 10, { dependencies: ['video-base'] }),
    layer('mask-base', 'mask', 'mask-1', 0, totalDurationMs, 20, { dependencies: ['overlay-base'] }),
    layer('captions-layer', 'caption', 'captions-1', 0, totalDurationMs, 30, { dependencies: ['video-base'] }),
    layer('graphics-base', 'graphics', 'graphics-1', 0, totalDurationMs, 40, { dependencies: ['video-base'] }),
    layer('graphics-lower-third', 'graphics', 'graphics-1', 0, totalDurationMs, 41, { dependencies: ['graphics-base'] }),
    layer('graphics-map', 'graphics', 'graphics-1', 0, totalDurationMs, 42, { dependencies: ['graphics-base'] }),
    layer('graphics-chart', 'graphics', 'graphics-1', 0, totalDurationMs, 43, { dependencies: ['graphics-base'] }),
    layer('graphics-callout', 'graphics', 'graphics-1', 0, totalDurationMs, 44, { dependencies: ['graphics-base'] }),
    layer('graphics-label', 'graphics', 'graphics-1', 0, totalDurationMs, 45, { dependencies: ['graphics-base'] }),
    layer('graphics-diagram', 'graphics', 'graphics-1', 0, totalDurationMs, 46, { dependencies: ['graphics-base'] }),
    layer('graphics-infographic', 'graphics', 'graphics-1', 0, totalDurationMs, 47, { dependencies: ['graphics-base'] }),
    layer('graphics-progress', 'graphics', 'graphics-1', 0, totalDurationMs, 48, { dependencies: ['graphics-base'] }),
    layer('graphics-timeline-marker', 'graphics', 'graphics-1', 0, totalDurationMs, 49, { dependencies: ['graphics-base'] }),
    layer('metadata-layer', 'metadata', 'metadata-1', 0, totalDurationMs, 100, {}),

    // Audio stack
    layer('audio-mix', 'audio', 'audio-1', 0, totalDurationMs, 0, {}),
    layer('voiceover-layer', 'voiceover', 'voiceover-1', 0, totalDurationMs, 1, { dependencies: ['audio-mix'] }),
    layer('music-layer', 'music', 'music-1', 0, totalDurationMs, 2, { dependencies: ['audio-mix'] }),
    layer('sfx-layer', 'sfx', 'sfx-1', 0, totalDurationMs, 3, { dependencies: ['audio-mix'] }),
  ];
}

interface LayerOptions {
  blendMode?: LayerDefinition['blendMode'];
  opacity?: number;
  visible?: boolean;
  dependencies?: string[];
}

function layer(
  id: string,
  kind: LayerDefinition['kind'],
  trackId: string,
  startMs: number,
  endMs: number,
  priority: number,
  options: LayerOptions,
): LayerDefinition {
  return {
    id,
    name: id,
    kind,
    trackId,
    startMs,
    endMs,
    priority,
    visible: options.visible ?? true,
    opacity: options.opacity ?? 1,
    blendMode: options.blendMode ?? 'normal',
    dependencies: options.dependencies ?? [],
  };
}

/** Sorts layers so lower priorities are drawn first. */
export function orderLayersByPriority(layers: readonly LayerDefinition[]): LayerDefinition[] {
  return [...layers].sort((a, b) => a.priority - b.priority || a.startMs - b.startMs);
}

/**
 * Topologically orders layers by their dependencies. Returns the ordered ids
 * and whether the dependency graph contains a cycle.
 */
export function resolveLayerDependencies(layers: readonly LayerDefinition[]): { order: string[]; hasCycle: boolean } {
  const byId = new Map(layers.map((entry) => [entry.id, entry]));
  const indegree = new Map<string, number>();
  const dependents = new Map<string, string[]>();

  for (const entry of layers) {
    indegree.set(entry.id, 0);
    dependents.set(entry.id, []);
  }
  for (const entry of layers) {
    for (const dep of entry.dependencies) {
      if (!byId.has(dep)) continue;
      indegree.set(entry.id, (indegree.get(entry.id) ?? 0) + 1);
      dependents.get(dep)?.push(entry.id);
    }
  }

  const queue = layers.filter((entry) => (indegree.get(entry.id) ?? 0) === 0).map((entry) => entry.id);
  const order: string[] = [];
  while (queue.length > 0) {
    const id = queue.shift()!;
    order.push(id);
    for (const dependent of dependents.get(id) ?? []) {
      const next = (indegree.get(dependent) ?? 1) - 1;
      indegree.set(dependent, next);
      if (next === 0) queue.push(dependent);
    }
  }
  return { order, hasCycle: order.length !== layers.length };
}
