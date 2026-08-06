import { describe, expect, it } from 'vitest';
import type { ResearchReport } from '@cineflow/shared';
import { generateHooks, scoreHook } from './generator.js';

const REPORT = {
  schemaVersion: '1.0.0',
  topic: 'Roman engineering',
  executiveSummary: 'summary',
  knowledgeGraph: { topic: 'Roman engineering', entities: [], relationships: [], timeline: [] },
  timeline: [{ date: '27 BC', label: 'The aqueducts were built in 27 BC', entityIds: [], citationIds: [] }],
  importantFacts: [],
  interestingFacts: [{ id: 'f1', statement: 'Roman concrete gets stronger after 2000 years', importance: 8, entityIds: [] }],
  viewerHooks: ['Experts still disagree on the fall of Rome'],
  visualOpportunities: [],
  suggestedChapters: ['Origins'],
  suggestedStoryArc: ['Hook: open with the most surprising finding'],
  questionsRaised: ['Is it true that Roman concrete is still growing stronger?'],
  knowledgeGaps: ['Few dated events found'],
  citations: [],
  verdicts: [
    {
      claimId: 'c1',
      status: 'contradicted',
      confidence: 0.4,
      supporting: [],
      contradicting: [{ sourceId: 's1', url: 'https://example.com', evidence: 'disputes the claim', confidence: 0.5, extractedAt: new Date().toISOString() }],
    },
  ],
  quality: { coverage: 0.5, accuracy: 0.6, novelty: 0.7, sourceDiversity: 0.5, factConfidence: 0.6, visualRichness: 0.5, narrativePotential: 0.7, seoPotential: 0.6 },
  confidence: 0.6,
} satisfies ResearchReport;

describe('generateHooks', () => {
  it('generates multiple hook candidates from report material', () => {
    const hooks = generateHooks(REPORT);
    expect(hooks.length).toBeGreaterThanOrEqual(3);
    expect(hooks.every((h) => h.text.length > 5)).toBe(true);
  });

  it('sorts best first', () => {
    const hooks = generateHooks(REPORT);
    for (let i = 1; i < hooks.length; i += 1) {
      expect(hooks[i - 1]!.overall).toBeGreaterThanOrEqual(hooks[i]!.overall);
    }
  });

  it('produces a question hook from questions raised', () => {
    const question = generateHooks(REPORT).find((h) => h.type === 'question');
    expect(question).toBeDefined();
    expect(question?.text).toContain('?');
  });

  it('produces an unexpected fact hook from interesting facts', () => {
    const unexpected = generateHooks(REPORT).find((h) => h.type === 'unexpected-fact');
    expect(unexpected).toBeDefined();
    expect(unexpected?.text).toContain('concrete');
  });
});

describe('scoreHook', () => {
  it('scores all four axes in range and computes overall', () => {
    const hook = scoreHook(REPORT, 'mystery', 'The mystery of Roman concrete.', { curiosityLevel: 0.8 });
    for (const key of ['curiosity', 'novelty', 'retention', 'audienceFit', 'overall'] as const) {
      expect(hook[key]).toBeGreaterThanOrEqual(0);
      expect(hook[key]).toBeLessThanOrEqual(1);
    }
    expect(hook.overall).toBeGreaterThan(0);
  });

  it('curiosity hooks score higher with a curious audience', () => {
    const high = scoreHook(REPORT, 'curiosity', 'Nobody talks about this.', { curiosityLevel: 1 });
    const low = scoreHook(REPORT, 'curiosity', 'Nobody talks about this.', { curiosityLevel: 0 });
    expect(high.curiosity).toBeGreaterThan(low.curiosity);
  });
});
