import { describe, expect, it } from 'vitest';
import type { ResearchReport } from '@cineflow/shared';
import { planStory } from './planner.js';

const REPORT = {
  schemaVersion: '1.0.0',
  topic: 'Roman engineering',
  executiveSummary: 'Rome built with concrete that survives today.',
  knowledgeGraph: { topic: 'Roman engineering', entities: [], relationships: [], timeline: [] },
  timeline: [
    { date: '27 BC', label: 'Aqueducts built in 27 BC', entityIds: [], citationIds: [] },
    { date: '80 AD', label: 'Colosseum completed in 80 AD', entityIds: [], citationIds: [] },
    { date: '476 AD', label: 'Fall of Rome in 476 AD', entityIds: [], citationIds: [] },
  ],
  importantFacts: [],
  interestingFacts: [{ id: 'f1', statement: 'Roman concrete gets stronger over time', importance: 8, entityIds: [] }],
  viewerHooks: ['Experts still disagree on the fall of Rome'],
  visualOpportunities: [],
  suggestedChapters: ['Origins'],
  suggestedStoryArc: ['Hook'],
  questionsRaised: ['Why did Rome fall?'],
  knowledgeGaps: ['The exact mortar recipe is still debated'],
  citations: [],
  verdicts: [
    {
      claimId: 'c1',
      status: 'contradicted',
      confidence: 0.4,
      supporting: [],
      contradicting: [{ sourceId: 's1', url: 'https://example.com', evidence: 'x', confidence: 0.5, extractedAt: new Date().toISOString() }],
    },
  ],
  quality: { coverage: 0.5, accuracy: 0.6, novelty: 0.7, sourceDiversity: 0.5, factConfidence: 0.6, visualRichness: 0.5, narrativePotential: 0.7, seoPotential: 0.6 },
  confidence: 0.6,
} satisfies ResearchReport;

describe('planStory', () => {
  it('produces the full beat sequence', () => {
    const beats = planStory(REPORT);
    const types = beats.map((b) => b.type);
    expect(types).toContain('opening');
    expect(types).toContain('hook');
    expect(types).toContain('curiosity-progression');
    expect(types).toContain('emotional-pacing');
    expect(types).toContain('information-flow');
    expect(types).toContain('reveal');
    expect(types).toContain('ending');
    expect(types).toContain('call-to-action');
  });

  it('orders beats: opening first, cta last', () => {
    const beats = planStory(REPORT);
    expect(beats[0]?.type).toBe('opening');
    expect(beats[beats.length - 1]?.type).toBe('call-to-action');
  });

  it('traces beats to research material', () => {
    const beats = planStory(REPORT);
    const hook = beats.find((b) => b.type === 'hook');
    expect(hook?.intent).toContain('disagree');
    const reveal = beats.find((b) => b.type === 'reveal');
    expect(reveal?.intent).toContain('80 AD');
  });
});
