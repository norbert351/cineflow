import { describe, expect, it } from 'vitest';
import { attentionCurveFor, sceneDurationSec } from './engine.js';

const BASE = {
  narrationWords: 30,
  readingSpeedWpm: 150,
  energy: 0.6,
  visualComplexity: 0.5,
  revealStage: 'build',
  attentionCurve: 'hold' as const,
};

describe('sceneDurationSec', () => {
  it('derives duration from narration rhythm', () => {
    const duration = sceneDurationSec(BASE);
    // 30 words at 150 wpm = 12s narration, hold curve keeps it near that
    expect(duration).toBeGreaterThanOrEqual(10);
    expect(duration).toBeLessThanOrEqual(16);
  });

  it('gives complex scenes more time', () => {
    const simple = sceneDurationSec({ ...BASE, visualComplexity: 0.2 });
    const complex = sceneDurationSec({ ...BASE, visualComplexity: 0.9 });
    expect(complex).toBeGreaterThan(simple);
  });

  it('gives reveals extra room to land', () => {
    const normal = sceneDurationSec(BASE);
    const reveal = sceneDurationSec({ ...BASE, revealStage: 'climax' });
    expect(reveal).toBeGreaterThan(normal);
  });

  it('varies durations by context, never fixed', () => {
    const durations = (['rise', 'hold', 'peak', 'settle', 'rest'] as const).map((curve) => ({
      curve,
      d: sceneDurationSec({ ...BASE, attentionCurve: curve }),
    }));
    for (const entry of durations) {
      expect(entry.d).toBeGreaterThanOrEqual(3);
    }
    const distinct = new Set(durations.map((e) => e.d));
    expect(distinct.size).toBeGreaterThan(1);
  });
});

describe('attentionCurveFor', () => {
  it('peaks at reveals, rests at reflection', () => {
    expect(attentionCurveFor(0.6, 'climax')).toBe('peak');
    expect(attentionCurveFor(0.4, 'reflection')).toBe('rest');
    expect(attentionCurveFor(0.9, 'setup')).toBe('rise');
    expect(attentionCurveFor(0.6, 'build')).toBe('hold');
  });
});
