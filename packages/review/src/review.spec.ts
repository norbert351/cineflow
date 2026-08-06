import { describe, expect, it } from 'vitest';
import type { Persona, ScriptReport } from '@cineflow/shared';
import { scriptReportSchema } from '@cineflow/shared';
import { evaluateScript, type ReviewContext } from './evaluate.js';
import { applyRevision, revise } from './revision.js';

const PERSONA: Persona = {
  channelId: 'documentary-deep-currents',
  voice: 'deep',
  tone: 'authoritative',
  sentenceLength: 'medium',
  vocabulary: 'rich',
  humor: 0.1,
  energy: 0.6,
  narrativeRhythm: 'varied',
  curiosityLevel: 0.8,
};

function context(overrides: Partial<ReviewContext> = {}): ReviewContext {
  return {
    persona: PERSONA,
    knownClaims: ['claim-fact-0', 'claim-fact-1', 'f1'],
    knownSources: ['source-1', 'source-2'],
    threshold: 0.7,
    ...overrides,
  };
}

function makeReport(overrides: Partial<ScriptReport> = {}): ScriptReport {
  return scriptReportSchema.parse({
    schemaVersion: '1.0.0',
    topic: 'Roman engineering',
    title: 'How Rome Built Things',
    alternativeTitles: ['Roman Secrets'],
    selectedHook: {
      id: 'hook-question',
      type: 'question',
      text: 'How did Roman concrete survive 2000 years?',
      curiosity: 0.9,
      novelty: 0.7,
      retention: 0.8,
      audienceFit: 0.8,
      overall: 0.82,
      sourceIds: ['claim-fact-0'],
    },
    hook: 'How did Roman concrete survive 2000 years?',
    estimatedDurationSec: 600,
    wordCount: 900,
    readingTimeSec: 360,
    narration: [
      {
        chapterId: 'ch-1',
        title: 'Origins',
        paragraphs: [
          {
            text: 'Rome built the aqueducts in 27 BC. This is a second sentence about concrete.',
            sourceIds: ['claim-fact-0'],
            visualCues: ['aqueduct ruins'],
          },
        ],
      },
      {
        chapterId: 'ch-2',
        title: 'Legacy',
        paragraphs: [
          {
            text: 'The Colosseum held 50,000 spectators in 80 AD. The concrete is still strong today.',
            sourceIds: ['claim-fact-1'],
            visualCues: ['colosseum'],
          },
        ],
      },
    ],
    chapterBreakdown: [
      {
        id: 'ch-1',
        title: 'Origins',
        goal: 'hook',
        keyFacts: ['claim-fact-0'],
        visualOpportunities: ['aqueduct ruins'],
        narrationGoal: 'open',
        emotionalObjective: 'curiosity',
        expectedDurationSec: 300,
        transition: 'From there we move into the legacy.',
      },
      {
        id: 'ch-2',
        title: 'Legacy',
        goal: 'close',
        keyFacts: ['claim-fact-1'],
        visualOpportunities: ['colosseum'],
        narrationGoal: 'close',
        emotionalObjective: 'resolution',
        expectedDurationSec: 300,
        transition: 'And that brings us to the end.',
      },
    ],
    storyBeats: [
      { id: 'b1', type: 'opening', label: 'Opening', intent: 'Set the scene', sourceIds: ['claim-fact-0'] },
      { id: 'b2', type: 'hook', label: 'Hook', intent: 'Grab attention', sourceIds: ['claim-fact-0'] },
      { id: 'b3', type: 'ending', label: 'Ending', intent: 'Close', sourceIds: ['claim-fact-1'] },
      { id: 'b4', type: 'call-to-action', label: 'Call to action', intent: 'Explore further', sourceIds: [] },
    ],
    visualCues: ['aqueduct ruins', 'colosseum'],
    citationReferences: ['source-1', 'source-2'],
    transitionNotes: ['From there we move into the legacy.'],
    musicSuggestions: ['cinematic ambient'],
    emotionalCurve: [
      { label: 'curiosity', intensity: 0.8 },
      { label: 'resolution', intensity: 0.4 },
    ],
    seoKeywords: ['roman concrete'],
    thumbnailIdeas: ['broken aqueduct'],
    confidence: 0.8,
    ...overrides,
  });
}

describe('evaluateScript', () => {
  it('scores every metric on a well formed script', () => {
    const { scores, passed, issues } = evaluateScript(makeReport(), context());
    expect(passed).toBe(true);
    expect(issues).toHaveLength(0);
    for (const key of Object.keys(scores)) {
      expect(scores[key as keyof typeof scores]).toBeGreaterThanOrEqual(0);
      expect(scores[key as keyof typeof scores]).toBeLessThanOrEqual(1);
    }
    expect(scores.overall).toBeGreaterThan(0.8);
  });

  it('flags unsourced paragraphs as high severity', () => {
    const report = makeReport({
      narration: [
        {
          chapterId: 'ch-1',
          title: 'Origins',
          paragraphs: [{ text: 'Rome invented the internet.', sourceIds: [], visualCues: [] }],
        },
      ],
    });
    const { passed, issues } = evaluateScript(report, context());
    expect(passed).toBe(false);
    expect(issues.some((i) => i.type === 'unsupported-fact' && i.severity === 'high')).toBe(true);
  });

  it('flags unknown source ids as unsupported facts', () => {
    const report = makeReport({
      narration: [
        {
          chapterId: 'ch-1',
          title: 'Origins',
          paragraphs: [{ text: 'A wild claim.', sourceIds: ['no-such-id'], visualCues: [] }],
        },
      ],
    });
    const { issues } = evaluateScript(report, context());
    expect(issues.some((i) => i.type === 'unsupported-fact')).toBe(true);
  });

  it('detects repeated wording', () => {
    const paragraph = { text: 'The Colosseum held 50,000 spectators in 80 AD.', sourceIds: ['claim-fact-1'], visualCues: [] };
    const report = makeReport({
      narration: [
        { chapterId: 'ch-1', title: 'Origins', paragraphs: [paragraph] },
        { chapterId: 'ch-2', title: 'Legacy', paragraphs: [paragraph] },
      ],
    });
    const { issues } = evaluateScript(report, context());
    expect(issues.some((i) => i.type === 'repeated-wording')).toBe(true);
  });
});

describe('applyRevision', () => {
  it('drops unsourced paragraphs', () => {
    const report = makeReport({
      narration: [
        {
          chapterId: 'ch-1',
          title: 'Origins',
          paragraphs: [
            { text: 'Sourced line.', sourceIds: ['claim-fact-0'], visualCues: [] },
            { text: 'Unsupported line.', sourceIds: [], visualCues: [] },
          ],
        },
      ],
    });
    const fixed = applyRevision(report, [{ type: 'unsupported-fact', severity: 'high', detail: 'x', location: 'narration' }]);
    expect(fixed.narration[0]?.paragraphs.map((p) => p.text)).toEqual(['Sourced line.']);
  });

  it('adds an ending beat when missing', () => {
    const report = makeReport({
      storyBeats: [
        { id: 'b1', type: 'opening', label: 'Opening', intent: 'Set the scene', sourceIds: [] },
      ],
    });
    const fixed = applyRevision(report, [{ type: 'weak-ending', severity: 'medium', detail: 'x' }]);
    expect(fixed.storyBeats.some((b) => b.type === 'ending')).toBe(true);
  });

  it('recomputes word count after edits', () => {
    const report = makeReport({
      narration: [
        {
          chapterId: 'ch-1',
          title: 'Origins',
          paragraphs: [
            { text: 'One two three four five.', sourceIds: ['claim-fact-0'], visualCues: [] },
            { text: 'Six seven eight.', sourceIds: [], visualCues: [] },
          ],
        },
      ],
    });
    const fixed = applyRevision(report, [{ type: 'unsupported-fact', severity: 'high', detail: 'x' }]);
    expect(fixed.wordCount).toBe(5);
  });
});

describe('revise', () => {
  it('returns immediately when the script passes', () => {
    const report = makeReport();
    const result = revise(report, { evaluate: (r) => evaluateScript(r, context()) });
    expect(result.revisions).toBe(0);
    expect(result.evaluation.passed).toBe(true);
  });

  it('converges within the revision budget', () => {
    const report = makeReport({
      narration: [
        {
          chapterId: 'ch-1',
          title: 'Origins',
          paragraphs: [
            { text: 'Good sourced line about concrete.', sourceIds: ['claim-fact-0'], visualCues: [] },
            { text: 'Bad line with no source.', sourceIds: [], visualCues: [] },
          ],
        },
      ],
    });
    const result = revise(report, {
      maxRevisions: 2,
      evaluate: (r) => evaluateScript(r, context()),
    });
    expect(result.revisions).toBeLessThanOrEqual(2);
    expect(result.report.narration.flatMap((c) => c.paragraphs).every((p) => (p.sourceIds?.length ?? 0) > 0)).toBe(true);
  });

  it('stops when the budget is exhausted', () => {
    const report = makeReport({
      narration: [
        {
          chapterId: 'ch-1',
          title: 'Origins',
          paragraphs: [{ text: 'Unfixable line.', sourceIds: [], visualCues: [] }],
        },
      ],
    });
    const result = revise(report, {
      maxRevisions: 1,
      evaluate: (r) => evaluateScript(r, context({ threshold: 1 })),
    });
    expect(result.revisions).toBe(1);
    expect(result.evaluation.passed).toBe(false);
  });
});
