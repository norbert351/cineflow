import { describe, expect, it } from 'vitest';
import type { StoryBeat } from '@cineflow/shared';
import { planNarrative } from './planner.js';

const BEATS: StoryBeat[] = [
  { id: 'b1', type: 'opening', label: 'Opening', intent: 'Set the scene', sourceIds: ['s1'] },
  { id: 'b2', type: 'hook', label: 'Hook', intent: 'Grab attention', sourceIds: ['s2'] },
  { id: 'b3', type: 'information-flow', label: 'Information flow', intent: 'Walk the chronology', sourceIds: ['s3'] },
  { id: 'b4', type: 'reveal', label: 'Reveal', intent: 'Turning point', sourceIds: ['s4'] },
  { id: 'b5', type: 'ending', label: 'Ending', intent: 'Close', sourceIds: ['s5'] },
  { id: 'b6', type: 'call-to-action', label: 'Call to action', intent: 'Explore further', sourceIds: ['s6'] },
];

describe('planNarrative', () => {
  it('builds an emotional curve with peaks at hook and reveal', () => {
    const plan = planNarrative(BEATS);
    expect(plan.emotionalCurve).toHaveLength(BEATS.length);
    const hook = plan.emotionalCurve.find((c) => c.label === 'Hook');
    const reveal = plan.emotionalCurve.find((c) => c.label === 'Reveal');
    const ending = plan.emotionalCurve.find((c) => c.label === 'Ending');
    expect(hook?.intensity).toBe(0.9);
    expect(reveal?.intensity).toBe(1);
    expect(ending?.intensity).toBeLessThan(reveal!.intensity);
  });

  it('paces hooks with short punchy sentences', () => {
    const plan = planNarrative(BEATS);
    const hook = plan.pacing.find((p) => p.section === 'Hook');
    expect(hook?.sentenceLength).toBe('short');
    expect(hook?.energy).toBeGreaterThan(0.8);
  });

  it('extracts information flow from narrative beats', () => {
    const plan = planNarrative(BEATS);
    expect(plan.informationFlow).toContain('Walk the chronology');
  });
});
