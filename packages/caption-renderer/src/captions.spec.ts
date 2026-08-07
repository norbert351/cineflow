import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildAss, renderCaptions } from './captions.js';

const STYLE = {
  position: 'bottom-center' as const,
  fontFamily: 'Inter',
  fontSize: 44,
  fontWeight: 600,
  color: '#ffffff',
  highlightColor: '#ff00ff',
  backgroundOpacity: 0.5,
  safeZone: 'tv' as const,
};

describe('caption renderer', () => {
  it('writes ASS dialogue with exact timing', () => {
    const ass = buildAss(
      [{ startMs: 500, endMs: 2000, text: 'Deep water hides strange lights', highlightWordIndex: 2, animation: 'highlight-word' }],
      STYLE,
      1920,
      1080,
    );
    expect(ass).toContain('[Script Info]');
    expect(ass).toContain('PlayResX: 1920');
    expect(ass).toContain('Dialogue: 0,0:00:00.50,0:00:02.00,Default,,0,0,0,,');
    expect(ass).toContain('\\c&H00FF00FF');
  });

  it('does not invent captions: text is copied verbatim', () => {
    const text = 'Some creatures make their own light';
    const ass = buildAss([{ startMs: 0, endMs: 1000, text, animation: 'fade-in' }], STYLE, 1920, 1080);
    expect(ass).toContain(text);
    expect(ass).not.toContain('Nobody told me to say this');
  });

  it('respects safe zone and position', () => {
    const phoneStyle = { ...STYLE, safeZone: 'phone' as const, position: 'bottom-left' as const };
    const ass = buildAss([{ startMs: 0, endMs: 1000, text: 'x', animation: 'fade-in' }], phoneStyle, 1080, 1920);
    expect(ass).toContain('Alignment, MarginL');
    expect(ass).toContain(',1,65,65,60,1');
  });

  it('renders to a file and produces a subtitles filter', () => {
    const path = join(tmpdir(), `captions-test-${Date.now()}.ass`);
    const rendering = renderCaptions([{ startMs: 0, endMs: 1000, text: 'hello', animation: 'fade-in' }], STYLE, 1920, 1080, path);
    expect(rendering.entries).toBe(1);
    expect(rendering.filter).toContain('subtitles=');
  });

  it('handles empty caption plans', () => {
    const ass = buildAss([], STYLE, 1920, 1080);
    expect(ass).toContain('[Events]');
  });
});
