import { describe, expect, it } from 'vitest';
import type { PacingPoint, ScriptReport } from '@cineflow/shared';
import { planRetention } from './planner.js';

const PACING: PacingPoint[] = [
  { chapterId: 'chapter-1', mode: 'brisk', energy: 0.7, sentenceLength: 'medium', density: 0.6 },
  { chapterId: 'chapter-2', mode: 'slow', energy: 0.3, sentenceLength: 'long', density: 0.3 },
  { chapterId: 'chapter-3', mode: 'fast', energy: 0.8, sentenceLength: 'short', density: 0.7 },
];

const REPORT = {
  narration: [
    { chapterId: 'chapter-1', title: 'Opening', paragraphs: [{ text: 'A strong hook question.' }] },
    {
      chapterId: 'chapter-2',
      title: 'Background',
      paragraphs: [{ text: 'The historical context, however, furthermore, moreover, additionally explains everything in a very long and detailed explanation of the background history.' }],
    },
    { chapterId: 'chapter-3', title: 'Reveal', paragraphs: [{ text: 'The answer.' }] },
  ],
} as unknown as ScriptReport;

describe('planRetention', () => {
  it('flags risky chapters with reasons and recommendations', () => {
    const risks = planRetention(REPORT, PACING);
    expect(risks.length).toBeGreaterThanOrEqual(1);
    const slow = risks.find((r) => r.chapterId === 'chapter-2');
    expect(slow).toBeDefined();
    expect(slow?.risk).toBe('high');
    expect(slow?.reason.length).toBeGreaterThan(0);
    expect(slow?.recommendation.length).toBeGreaterThan(0);
  });

  it('keeps predicted drop-off in range', () => {
    const risks = planRetention(REPORT, PACING);
    for (const risk of risks) {
      expect(risk.predictedDropOff).toBeGreaterThanOrEqual(0);
      expect(risk.predictedDropOff).toBeLessThanOrEqual(1);
    }
  });

  it('does not flag a fast reveal chapter', () => {
    const risks = planRetention(REPORT, PACING);
    expect(risks.some((r) => r.chapterId === 'chapter-3')).toBe(false);
  });
});
