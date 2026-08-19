import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ResearchReport, ScriptInput } from '@cineflow/shared';
import { channelConfigSchema, researchReportSchema, scriptReportSchema } from '@cineflow/shared';
import { personaFor, resolveStyle, selectHook, writeScript } from './writer.js';

function makeInput(overrides: Partial<ResearchReport> = {}): ScriptInput {
  const raw = readFileSync(join(process.cwd(), '../../configs/channels/documentary-deep-currents.json'), 'utf8');
  const report: ResearchReport = researchReportSchema.parse({
    schemaVersion: '1.0.0',
    topic: 'Roman engineering',
    executiveSummary: 'Rome built with concrete that survives today.',
    knowledgeGraph: { topic: 'Roman engineering', entities: [], relationships: [], timeline: [] },
    timeline: [
      { date: '27 BC', label: 'Aqueducts built in 27 BC', entityIds: [], citationIds: ['s1'] },
      { date: '80 AD', label: 'Colosseum completed in 80 AD', entityIds: [], citationIds: ['s2'] },
      { date: '476 AD', label: 'Fall of Rome in 476 AD', entityIds: [], citationIds: ['s3'] },
    ],
    importantFacts: [
      { id: 'f1', statement: 'Roman concrete gets stronger over time', importance: 8, entityIds: [] },
      { id: 'f2', statement: 'The Colosseum held 50,000 spectators', importance: 7, entityIds: [] },
      { id: 'f3', statement: 'Rome fell in 476 AD', importance: 6, entityIds: [] },
    ],
    interestingFacts: [
      { id: 'f4', statement: 'Roman concrete survives underwater for 2000 years', importance: 8, entityIds: [] },
    ],
    viewerHooks: ['Experts still disagree on the fall of Rome'],
    visualOpportunities: [
      { subject: 'aqueduct ruins', description: 'aerial view', visualTypes: ['photography'], citationIds: [] },
      { subject: 'colosseum interior', description: 'wide shot', visualTypes: ['photography'], citationIds: [] },
    ],
    suggestedChapters: ['Origins', 'Engineering', 'Legacy'],
    suggestedStoryArc: ['Hook', 'Explore', 'Close'],
    questionsRaised: ['Why did Rome fall?'],
    knowledgeGaps: ['The exact mortar recipe is still debated'],
    citations: [
      { sourceId: 's1', url: 'https://example.com/1', evidence: 'x', confidence: 0.8, extractedAt: new Date().toISOString() },
      { sourceId: 's2', url: 'https://example.com/2', evidence: 'y', confidence: 0.7, extractedAt: new Date().toISOString() },
      { sourceId: 's3', url: 'https://example.com/3', evidence: 'z', confidence: 0.9, extractedAt: new Date().toISOString() },
    ],
    verdicts: [],
    quality: { coverage: 0.6, accuracy: 0.7, novelty: 0.5, sourceDiversity: 0.5, factConfidence: 0.7, visualRichness: 0.6, narrativePotential: 0.8, seoPotential: 0.6 },
    confidence: 0.72,
    ...overrides,
  });
  return {
    channel: channelConfigSchema.parse(JSON.parse(raw)),
    research: report,
    brief: 'A documentary for history enthusiasts',
  };
}

describe('resolveStyle', () => {
  it('maps free-form tone styles to canonical styles', () => {
    expect(resolveStyle('calm documentary')).toBe('documentary');
    expect(resolveStyle('fast tech news')).toBe('technology');
    expect(resolveStyle('story time for kids')).toBe('storytelling');
    expect(resolveStyle('anything else')).toBe('documentary');
  });
});

describe('personaFor', () => {
  it('derives a persona from the channel', () => {
    const channel = makeInput().channel;
    const persona = personaFor(channel);
    expect(persona.channelId).toBe('documentary-deep-currents');
    expect(persona.voice).toBe(channel.voice.voice);
    expect(persona.tone).toContain('documentary');
  });
});

describe('selectHook', () => {
  it('returns the best hook when candidates exist', () => {
    const hooks = [
      { id: 'a', type: 'question' as const, text: 'A', curiosity: 0.5, novelty: 0.5, retention: 0.5, audienceFit: 0.5, overall: 0.6, sourceIds: [] },
      { id: 'b', type: 'mystery' as const, text: 'B', curiosity: 0.9, novelty: 0.8, retention: 0.8, audienceFit: 0.7, overall: 0.85, sourceIds: [] },
    ];
    expect(selectHook(hooks).id).toBe('b');
  });

  it('falls back to a generic question hook when empty', () => {
    const hook = selectHook([]);
    expect(hook.id).toBe('hook-fallback');
    expect(hook.text.length).toBeGreaterThan(0);
  });
});

describe('writeScript', () => {
  it('produces a valid script report', () => {
    const { report, review, revisions } = writeScript(makeInput());
    expect(scriptReportSchema.safeParse(report).success).toBe(true);
    expect(report.topic).toBe('Roman engineering');
    expect(report.title.length).toBeGreaterThan(0);
    expect(report.wordCount).toBeGreaterThan(0);
    expect(report.readingTimeSec).toBeGreaterThan(0);
    expect(report.narration.length).toBeGreaterThan(0);
    expect(report.storyBeats.length).toBeGreaterThan(0);
    expect(report.emotionalCurve.length).toBeGreaterThan(0);
    expect(report.confidence).toBeCloseTo(0.72, 5);
    expect(revisions).toBeLessThanOrEqual(3);
    expect(review.passed).toBe(true);
  });

  it('every narration paragraph traces to report anchors', () => {
    const input = makeInput();
    const { report } = writeScript(input);
    const known = new Set([
      ...input.research.importantFacts.map((f) => f.id),
      ...input.research.interestingFacts.map((f) => f.id),
      ...input.research.citations.map((c) => c.sourceId),
    ]);
    for (const chapter of report.narration) {
      for (const paragraph of chapter.paragraphs) {
        expect(paragraph.sourceIds.length).toBeGreaterThan(0);
        for (const id of paragraph.sourceIds) {
          if (id.startsWith('gap-')) continue;
          expect(known.has(id) || id.startsWith('claim-')).toBe(true);
        }
      }
    }
  });

  it('applies style and persona to the narration', () => {
    const news = writeScript(makeInput(), { styleId: 'news' });
    const storytelling = writeScript(makeInput(), { styleId: 'storytelling' });
    expect(news.report.musicSuggestions).toContain('neutral news bed');
    expect(storytelling.report.musicSuggestions).toContain('narrative strings');
    expect(news.report.selectedHook.curiosity).toBeLessThanOrEqual(storytelling.report.selectedHook.curiosity);
  });

  it('is deterministic for identical inputs', () => {
    const first = writeScript(makeInput());
    const second = writeScript(makeInput());
    expect(first.report.title).toBe(second.report.title);
    expect(first.report.wordCount).toBe(second.report.wordCount);
    expect(first.report.selectedHook.text).toBe(second.report.selectedHook.text);
  });

  it('runs the revision loop when the draft is weak', () => {
    const input = makeInput({
      interestingFacts: [],
      viewerHooks: [],
      questionsRaised: [],
      knowledgeGaps: [],
      suggestedChapters: ['One'],
      citations: [],
    });
    const { report, revisions } = writeScript(input);
    // weak material should still produce a valid report within the budget
    expect(scriptReportSchema.safeParse(report).success).toBe(true);
    expect(revisions).toBeLessThanOrEqual(3);
  });
});
