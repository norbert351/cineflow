import { describe, expect, it } from 'vitest';
import type { TimelineRegion, Track } from '@cineflow/shared';
import { buildLayerStack, buildStandardTracks, orderLayersByPriority, resolveLayerDependencies } from './layers.js';

function sequence(totalDurationMs: number) {
  const region: TimelineRegion = { id: 'r1', kind: 'scene', startMs: 800, endMs: totalDurationMs - 1200, assetRefs: ['a1'], label: '' };
  return {
    clips: [],
    regions: [region],
    anchors: [],
    transitions: [],
    preRollMs: 800,
    postRollMs: 1200,
    totalDurationMs,
  };
}

describe('buildStandardTracks', () => {
  it('covers every track kind exactly once', () => {
    const tracks = buildStandardTracks();
    const kinds = tracks.map((track) => track.kind);
    expect(kinds).toEqual([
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
    ]);
    expect(new Set(tracks.map((track) => track.index)).size).toBe(tracks.length);
  });

  it('gives every track stable ids and names', () => {
    for (const track of buildStandardTracks()) {
      expect(track.id.length).toBeGreaterThan(0);
      expect(track.name.length).toBeGreaterThan(0);
      expect(track.visible).toBe(true);
    }
  });
});

describe('buildLayerStack', () => {
  it('spans the full timeline and carries the layer contract fields', () => {
    const layers = buildLayerStack({ sequence: sequence(10000) });
    expect(layers.length).toBeGreaterThan(10);
    for (const layer of layers) {
      expect(layer.startMs).toBe(0);
      expect(layer.endMs).toBe(10000);
      expect(layer.priority).toBeGreaterThanOrEqual(0);
      expect(layer.visible).toBe(true);
      expect(layer.opacity).toBeGreaterThan(0);
      expect(layer.opacity).toBeLessThanOrEqual(1);
      expect(['normal', 'multiply', 'screen', 'overlay']).toContain(layer.blendMode);
    }
  });

  it('orders video below captions and graphics, audio below voiceover', () => {
    const layers = buildLayerStack({ sequence: sequence(10000) });
    const byId = new Map(layers.map((layer) => [layer.id, layer]));
    expect(byId.get('video-base')!.priority).toBeLessThan(byId.get('captions-layer')!.priority);
    expect(byId.get('captions-layer')!.priority).toBeLessThan(byId.get('graphics-base')!.priority);
    expect(byId.get('audio-mix')!.priority).toBeLessThan(byId.get('voiceover-layer')!.priority);
    expect(byId.get('voiceover-layer')!.priority).toBeLessThan(byId.get('music-layer')!.priority);
  });

  it('declares dependencies for composite layers', () => {
    const layers = buildLayerStack({ sequence: sequence(10000) });
    const camera = layers.find((layer) => layer.id === 'camera-motion')!;
    expect(camera.dependencies).toContain('video-base');
    const caption = layers.find((layer) => layer.id === 'captions-layer')!;
    expect(caption.dependencies).toContain('video-base');
  });
});

describe('orderLayersByPriority', () => {
  it('sorts lower priorities first', () => {
    const layers = buildLayerStack({ sequence: sequence(10000) });
    const ordered = orderLayersByPriority(layers);
    for (let i = 1; i < ordered.length; i += 1) {
      expect(ordered[i]!.priority).toBeGreaterThanOrEqual(ordered[i - 1]!.priority);
    }
  });

  it('does not mutate the input array', () => {
    const layers = buildLayerStack({ sequence: sequence(10000) });
    const snapshot = layers.map((layer) => layer.id);
    orderLayersByPriority(layers);
    expect(layers.map((layer) => layer.id)).toEqual(snapshot);
  });
});

describe('resolveLayerDependencies', () => {
  it('orders the standard stack topologically without cycles', () => {
    const layers = buildLayerStack({ sequence: sequence(10000) });
    const { order, hasCycle } = resolveLayerDependencies(layers);
    expect(hasCycle).toBe(false);
    expect(order).toHaveLength(layers.length);
    // video-base must come before anything that depends on it
    expect(order.indexOf('video-base')).toBeLessThan(order.indexOf('camera-motion'));
    expect(order.indexOf('video-base')).toBeLessThan(order.indexOf('captions-layer'));
    expect(order.indexOf('graphics-base')).toBeLessThan(order.indexOf('graphics-map'));
  });

  it('detects dependency cycles', () => {
    const layers = [
      { id: 'a', name: 'a', kind: 'video' as const, trackId: 't1', startMs: 0, endMs: 1000, priority: 0, visible: true, opacity: 1, blendMode: 'normal' as const, dependencies: ['b'] },
      { id: 'b', name: 'b', kind: 'video' as const, trackId: 't1', startMs: 0, endMs: 1000, priority: 1, visible: true, opacity: 1, blendMode: 'normal' as const, dependencies: ['a'] },
    ];
    const { hasCycle, order } = resolveLayerDependencies(layers);
    expect(hasCycle).toBe(true);
    expect(order).toHaveLength(0);
  });
});

export type _TrackProbe = Track['kind'];
