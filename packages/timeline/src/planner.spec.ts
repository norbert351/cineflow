import { describe, expect, it } from 'vitest';
import type { EmotionPoint, PacingPoint, ScriptReport } from '@cineflow/shared';
import { planTimeline } from './planner.js';

const EMOTIONS: EmotionPoint[] = [
  { chapterId: 'chapter-1', primary: 'curiosity', secondary: 'mystery', energy: 0.7, intensity: 0.8, viewerExpectation: 'x', transitionEmotion: 'discovery' },
  { chapterId: 'chapter-2', primary: 'discovery', secondary: 'wonder', energy: 0.7, intensity: 0.7, viewerExpectation: 'x', transitionEmotion: 'escalation' },
  { chapterId: 'chapter-3', primary: 'escalation', secondary: 'tension', energy: 0.85, intensity: 0.9, viewerExpectation: 'x', transitionEmotion: 'awe' },
  { chapterId: 'chapter-4', primary: 'reflection', secondary: 'empathy', energy: 0.4, intensity: 0.6, viewerExpectation: 'x', transitionEmotion: 'satisfaction' },
];

const PACING: PacingPoint[] = [
  { chapterId: 'chapter-1', mode: 'steady', energy: 0.7, sentenceLength: 'medium', density: 0.5 },
  { chapterId: 'chapter-2', mode: 'brisk', energy: 0.7, sentenceLength: 'medium', density: 0.6 },
  { chapterId: 'chapter-3', mode: 'fast', energy: 0.85, sentenceLength: 'short', density: 0.8 },
  { chapterId: 'chapter-4', mode: 'slow', energy: 0.4, sentenceLength: 'long', density: 0.35 },
];

const REPORT = { estimatedDurationSec: 600 } as ScriptReport;

describe('planTimeline', () => {
  it('produces a timeline point per chapter', () => {
    const timeline = planTimeline(REPORT, EMOTIONS, PACING);
    expect(timeline).toHaveLength(4);
    for (const point of timeline) {
      expect(point.targetDurationSec).toBeGreaterThanOrEqual(20);
      expect(point.visualDensity).toBeGreaterThanOrEqual(0);
      expect(point.visualDensity).toBeLessThanOrEqual(1);
      expect(point.musicIntensity).toBeGreaterThanOrEqual(0);
      expect(point.musicIntensity).toBeLessThanOrEqual(1);
    }
  });

  it('durations roughly sum to the target', () => {
    const timeline = planTimeline(REPORT, EMOTIONS, PACING);
    const total = timeline.reduce((sum, p) => sum + p.targetDurationSec, 0);
    // rounding means a small tolerance
    expect(Math.abs(total - 600)).toBeLessThan(60);
  });

  it('uses match-cut for escalation and slow-fade at the end', () => {
    const timeline = planTimeline(REPORT, EMOTIONS, PACING);
    expect(timeline[2]?.transitionStyle).toBe('match-cut');
    expect(timeline[3]?.transitionStyle).toBe('slow-fade');
  });

  it('marks silence after the reveal', () => {
    const timeline = planTimeline(REPORT, EMOTIONS, PACING);
    expect(timeline[2]?.silenceOpportunities.length).toBeGreaterThan(0);
  });

  it('reduces music intensity for the reflection chapter', () => {
    const timeline = planTimeline(REPORT, EMOTIONS, PACING);
    expect(timeline[3]?.musicIntensity).toBeLessThan(timeline[2]?.musicIntensity ?? 1);
  });
});
