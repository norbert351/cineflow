import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { drawtextFor, renderGraphics } from './graphics.js';
import type { RenderGraphicTrack } from '@cineflow/shared';

function track(overrides: Partial<RenderGraphicTrack> = {}): RenderGraphicTrack {
  return {
    id: 'g1',
    kind: 'lower-third',
    startMs: 0,
    endMs: 1000,
    text: 'Deep Currents',
    data: {},
    config: { position: 'bottom-left', fontFamily: 'Inter', fontSize: 36, fontWeight: 600, color: '#ff00ff', animation: 'fade-in' },
    ...overrides,
  };
}

describe('graphics renderer', () => {
  it('builds a drawtext filter for text graphics', () => {
    const filter = drawtextFor(track(), 1920, 1080);
    expect(filter).toContain('drawtext=');
    expect(filter).toContain("text='Deep Currents'");
    expect(filter).toContain('fontcolor=#ff00ff@1');
  });

  it('escapes filter metacharacters in text', () => {
    const filter = drawtextFor(track({ text: "It's 1:2, ok; {rare}" }), 1920, 1080);
    expect(filter).toContain("It\\'s 1\\:2");
    expect(filter).not.toContain('; ok');
  });

  it('renders data graphics as SVG files', () => {
    const work = join(tmpdir(), `cineflow-gfx-${Date.now()}`);
    const rendering = renderGraphics(
      [track({ id: 'g-chart', kind: 'chart', text: 'Q3 2026' })],
      1920,
      1080,
      work,
    );
    expect(rendering.svgPaths['g-chart']).toContain('.svg');
    expect(rendering.drawtextFilters).toHaveLength(0);
  });

  it('never invents graphics: only approved tracks render', () => {
    const rendering = renderGraphics([], 1920, 1080, '/tmp/empty-gfx');
    expect(rendering.drawtextFilters).toHaveLength(0);
    expect(Object.keys(rendering.svgPaths)).toHaveLength(0);
  });
});
