import { describe, expect, it } from 'vitest';
import type { EmotionPoint } from '@cineflow/shared';
import { planPacing } from './planner.js';

const EMOTIONS: EmotionPoint[] = [
  { chapterId: 'chapter-1', primary: 'curiosity', secondary: 'mystery', energy: 0.7, intensity: 0.8, viewerExpectation: 'x', transitionEmotion: 'discovery' },
  { chapterId: 'chapter-2', primary: 'discovery', secondary: 'wonder', energy: 0.7, intensity: 0.7, viewerExpectation: 'x', transitionEmotion: 'escalation' },
  { chapterId: 'chapter-3', primary: 'escalation', secondary: 'tension', energy: 0.85, intensity: 0.9, viewerExpectation: 'x', transitionEmotion: 'awe' },
  { chapterId: 'chapter-4', primary: 'reflection', secondary: 'empathy', energy: 0.4, intensity: 0.6, viewerExpectation: 'x', transitionEmotion: 'satisfaction' },
];

describe('planPacing', () => {
  it('produces a pacing point per chapter', () => {
    const pacing = planPacing({ narration: [] } as never, EMOTIONS);
    expect(pacing).toHaveLength(4);
    for (const point of pacing) {
      expect(['slow', 'steady', 'brisk', 'fast']).toContain(point.mode);
      expect(point.energy).toBeGreaterThanOrEqual(0);
      expect(point.energy).toBeLessThanOrEqual(1);
    }
  });

  it('paces the reveal fastest and the ending slowest', () => {
    const pacing = planPacing({ narration: [] } as never, EMOTIONS);
    expect(pacing[2]?.mode).toBe('fast');
    expect(pacing[3]?.mode).toBe('slow');
    expect(pacing[2]?.sentenceLength).toBe('short');
    expect(pacing[3]?.sentenceLength).toBe('long');
  });

  it('matches pacing energy to emotion energy', () => {
    const pacing = planPacing({ narration: [] } as never, EMOTIONS);
    expect(pacing[2]?.energy).toBe(0.85);
    expect(pacing[3]?.energy).toBe(0.4);
  });
});
