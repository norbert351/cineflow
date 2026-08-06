import { describe, expect, it } from 'vitest';
import type { ScriptReport } from '@cineflow/shared';
import { creativeBlueprintSchema } from '@cineflow/shared';
import { direct } from './director.js';

const SCRIPT = {
  schemaVersion: '1.0.0',
  topic: 'Roman engineering',
  title: 'How Rome Built Forever',
  alternativeTitles: [],
  selectedHook: {
    id: 'hook-1',
    type: 'question',
    text: 'Why did the aqueducts outlast the empire?',
    curiosity: 0.9,
    novelty: 0.7,
    retention: 0.8,
    audienceFit: 0.9,
    overall: 0.83,
    sourceIds: [],
  },
  hook: 'Why did the aqueducts outlast the empire?',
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
  musicSuggestions: ['orchestral'],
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

describe('direct', () => {
  it('produces a schema-valid CreativeBlueprint', () => {
    const result = direct(SCRIPT);
    expect(creativeBlueprintSchema.safeParse(result.blueprint).success).toBe(true);
  });

  it('sets the core emotions from the arc', () => {
    const result = direct(SCRIPT);
    expect(result.blueprint.openingEmotion).toBe('curiosity');
    expect(result.blueprint.narrativeArc).toEqual(['curiosity', 'discovery', 'escalation', 'reveal', 'reflection', 'resolution']);
  });

  it('covers every chapter with emotion, pacing, and timeline data', () => {
    const result = direct(SCRIPT);
    expect(result.blueprint.emotionTimeline).toHaveLength(4);
    expect(result.blueprint.chapterEnergy).toHaveLength(4);
    expect(result.blueprint.visualDensityTargets).toHaveLength(4);
    expect(result.blueprint.transitionPlan).toHaveLength(3);
  });

  it('returns a review with an overall score', () => {
    const result = direct(SCRIPT);
    expect(result.review.scores.overall).toBeGreaterThanOrEqual(0);
    expect(result.review.scores.overall).toBeLessThanOrEqual(1);
    expect(result.revisions).toBeGreaterThanOrEqual(0);
  });
});
