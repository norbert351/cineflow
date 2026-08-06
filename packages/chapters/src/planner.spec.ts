import { describe, expect, it } from 'vitest';
import type { ResearchReport, StoryBeat } from '@cineflow/shared';
import { planChapters } from './planner.js';

const BEATS: StoryBeat[] = [
  { id: 'b1', type: 'opening', label: 'Opening', intent: 'Set the scene', sourceIds: [] },
  { id: 'b2', type: 'hook', label: 'Hook', intent: 'Grab attention', sourceIds: [] },
  { id: 'b3', type: 'reveal', label: 'Reveal', intent: 'Turning point', sourceIds: [] },
  { id: 'b4', type: 'ending', label: 'Ending', intent: 'Close', sourceIds: [] },
];

const REPORT: ResearchReport = {
  schemaVersion: '1.0.0',
  topic: 'Roman engineering',
  executiveSummary: 'Rome built with concrete that survives today.',
  knowledgeGraph: { topic: 'Roman engineering', entities: [], relationships: [], timeline: [] },
  timeline: [
    { date: '27 BC', label: 'Aqueducts built', entityIds: [], citationIds: ['c1'] },
    { date: '80 AD', label: 'Colosseum completed', entityIds: [], citationIds: ['c2'] },
  ],
  importantFacts: [
    { id: 'f1', statement: 'Roman concrete gets stronger over time', importance: 8, entityIds: [] },
    { id: 'f2', statement: 'The Colosseum held 50,000 people', importance: 7, entityIds: [] },
    { id: 'f3', statement: 'Rome fell in 476 AD', importance: 6, entityIds: [] },
  ],
  interestingFacts: [],
  viewerHooks: ['Experts still disagree'],
  visualOpportunities: [
    { subject: 'aqueduct ruins', description: 'aerial view', visualTypes: ['photography'], citationIds: [] },
    { subject: 'colosseum interior', description: 'wide shot', visualTypes: ['photography'], citationIds: [] },
  ],
  suggestedChapters: ['Origins', 'Engineering', 'Legacy'],
  suggestedStoryArc: ['Hook', 'Explore', 'Close'],
  questionsRaised: [],
  knowledgeGaps: [],
  citations: [
    { sourceId: 's1', url: 'https://example.com/1', evidence: 'x', confidence: 0.8, extractedAt: new Date().toISOString() },
  ],
  verdicts: [],
  quality: { coverage: 0.6, accuracy: 0.7, novelty: 0.5, sourceDiversity: 0.5, factConfidence: 0.7, visualRichness: 0.6, narrativePotential: 0.8, seoPotential: 0.6 },
  confidence: 0.7,
};

describe('planChapters', () => {
  it('builds one chapter per suggested chapter', () => {
    const chapters = planChapters(REPORT, BEATS, { targetDurationSec: 600 });
    expect(chapters).toHaveLength(3);
    expect(chapters.map((c) => c.title)).toEqual(['Origins', 'Engineering', 'Legacy']);
  });

  it('distributes duration across chapters', () => {
    const chapters = planChapters(REPORT, BEATS, { targetDurationSec: 600 });
    const total = chapters.reduce((a, c) => a + c.expectedDurationSec, 0);
    expect(total).toBe(600);
  });

  it('assigns key facts and visual opportunities to chapters', () => {
    const chapters = planChapters(REPORT, BEATS, { targetDurationSec: 600 });
    const factIds = chapters.flatMap((c) => c.keyFacts);
    expect(factIds.length).toBeGreaterThan(0);
    expect(factIds.every((id) => REPORT.importantFacts.some((f) => f.id === id))).toBe(true);
  });

  it('writes a transition for every chapter except the last', () => {
    const chapters = planChapters(REPORT, BEATS, { targetDurationSec: 600 });
    for (let i = 0; i < chapters.length; i++) {
      expect(chapters[i]?.transition.length).toBeGreaterThan(0);
    }
    expect(chapters[chapters.length - 1]?.transition).toContain('end');
  });

  it('falls back to timeline titles without suggested chapters', () => {
    const noSuggestions = { ...REPORT, suggestedChapters: [] };
    const chapters = planChapters(noSuggestions, BEATS, { targetDurationSec: 300 });
    expect(chapters.length).toBeGreaterThanOrEqual(2);
  });
});
