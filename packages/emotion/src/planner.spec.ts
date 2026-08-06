import { describe, expect, it } from 'vitest';
import type { ScriptReport } from '@cineflow/shared';
import { normalizeEmotion, planEmotions } from './planner.js';

const REPORT = {
  schemaVersion: '1.0.0',
  topic: 'Roman engineering',
  title: 'How Rome Built Forever',
  alternativeTitles: [],
  selectedHook: {
    id: 'hook-1',
    type: 'question',
    text: 'Why did Rome fall?',
    curiosity: 0.9,
    novelty: 0.7,
    retention: 0.8,
    audienceFit: 0.9,
    overall: 0.83,
    sourceIds: [],
  },
  hook: 'Why did Rome fall?',
  estimatedDurationSec: 600,
  wordCount: 1200,
  readingTimeSec: 300,
  narration: [
    { chapterId: 'chapter-1', title: 'Opening', paragraphs: [{ text: 't', sourceIds: [], visualCues: [] }] },
    { chapterId: 'chapter-2', title: 'Origins', paragraphs: [{ text: 't', sourceIds: [], visualCues: [] }] },
    { chapterId: 'chapter-3', title: 'Reveal', paragraphs: [{ text: 't', sourceIds: [], visualCues: [] }] },
    { chapterId: 'chapter-4', title: 'Closing', paragraphs: [{ text: 't', sourceIds: [], visualCues: [] }] },
  ],
  chapterBreakdown: [],
  storyBeats: [],
  visualCues: [],
  citationReferences: [],
  transitionNotes: [],
  musicSuggestions: [],
  emotionalCurve: [
    { label: 'curiosity', intensity: 0.9 },
    { label: 'wonder', intensity: 0.7 },
    { label: 'awe', intensity: 0.9 },
    { label: 'satisfaction', intensity: 0.5 },
  ],
  seoKeywords: [],
  thumbnailIdeas: [],
  confidence: 0.8,
} satisfies ScriptReport;

describe('planEmotions', () => {
  it('assigns an emotion point to every chapter', () => {
    const plan = planEmotions(REPORT);
    expect(plan).toHaveLength(4);
    for (const point of plan) {
      expect(point.primary.length).toBeGreaterThan(0);
      expect(point.secondary.length).toBeGreaterThan(0);
      expect(point.energy).toBeGreaterThanOrEqual(0);
      expect(point.energy).toBeLessThanOrEqual(1);
      expect(point.intensity).toBeGreaterThanOrEqual(0);
      expect(point.intensity).toBeLessThanOrEqual(1);
    }
  });

  it('opens with curiosity and closes with satisfaction', () => {
    const plan = planEmotions(REPORT);
    expect(plan[0]?.primary).toBe('curiosity');
    expect(plan[plan.length - 1]?.secondary).toBe('satisfaction');
    expect(plan[plan.length - 1]?.transitionEmotion).toBe('resolution');
  });

  it('rises in energy toward the reveal then settles', () => {
    const plan = planEmotions(REPORT);
    const energies = plan.map((p) => p.energy);
    // the reveal chapter (index 2) should carry high energy
    expect(energies[2]!).toBeGreaterThanOrEqual(energies[3]!);
  });

  it('hands the next emotion forward as a transition', () => {
    const plan = planEmotions(REPORT);
    expect(plan[0]?.transitionEmotion).toBe('discovery');
  });
});

describe('normalizeEmotion', () => {
  it('maps free-form labels to canonical emotions', () => {
    expect(normalizeEmotion('curiosity peaks')).toBe('curiosity');
    expect(normalizeEmotion('WONDER')).toBe('wonder');
    expect(normalizeEmotion('unknown thing')).toBe('curiosity');
  });
});
