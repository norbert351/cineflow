import { describe, expect, it } from 'vitest';
import {
  SCRIPT_STYLES,
  STORY_BEAT_TYPES,
  HOOK_TYPES,
  REVIEW_METRICS,
  REVIEW_ISSUES,
  styleConfigSchema,
  personaSchema,
  storyBeatSchema,
  hookCandidateSchema,
  narrativePlanSchema,
  chapterPlanSchema,
  narrationParagraphSchema,
  scriptReportSchema,
  scriptReviewSchema,
  type ScriptReport,
} from './script-platform.js';

/** A minimal valid script report built from a research report fixture. */
export function makeScriptReport(): ScriptReport {
  return scriptReportSchema.parse({
    schemaVersion: '1.0.0',
    topic: 'Roman engineering',
    title: 'How Rome Built Things That Outlasted Rome',
    alternativeTitles: ['Roman Concrete Secrets'],
    selectedHook: {
      id: 'hook-question',
      type: 'question',
      text: 'How did Roman concrete survive 2000 years underwater?',
      curiosity: 0.9,
      novelty: 0.7,
      retention: 0.8,
      audienceFit: 0.8,
      overall: 0.82,
      sourceIds: ['claim-fact-0'],
    },
    hook: 'How did Roman concrete survive 2000 years underwater?',
    estimatedDurationSec: 1200,
    wordCount: 2400,
    readingTimeSec: 960,
    narration: [
      {
        chapterId: 'ch-1',
        title: 'Opening',
        paragraphs: [
          {
            text: 'Rome built the aqueducts in 27 BC.',
            sourceIds: ['claim-fact-0'],
            visualCues: ['aqueduct ruins'],
          },
        ],
      },
    ],
    chapterBreakdown: [
      {
        id: 'ch-1',
        title: 'Opening',
        goal: 'hook the viewer',
        keyFacts: ['claim-fact-0'],
        visualOpportunities: ['aqueduct ruins'],
        narrationGoal: 'open with a strong question',
        emotionalObjective: 'curiosity',
        expectedDurationSec: 120,
        transition: 'From there we go underground.',
      },
    ],
    storyBeats: [
      {
        id: 'beat-1',
        type: 'opening',
        label: 'Opening',
        intent: 'grab attention',
        sourceIds: ['claim-fact-0'],
      },
    ],
    visualCues: ['aqueduct ruins'],
    citationReferences: ['source-1'],
    transitionNotes: ['From there we go underground.'],
    musicSuggestions: ['ambient strings, low pulse'],
    emotionalCurve: [{ label: 'curiosity', intensity: 0.8 }],
    seoKeywords: ['roman concrete', 'ancient engineering'],
    thumbnailIdeas: ['broken aqueduct at dawn'],
    confidence: 0.78,
  });
}

describe('script platform contracts', () => {
  it('registers all 11 styles', () => {
    expect(SCRIPT_STYLES).toHaveLength(11);
    for (const style of SCRIPT_STYLES) {
      expect(styleConfigSchema.safeParse(styleFixture(style)).success).toBe(true);
    }
  });

  it('accepts a valid persona', () => {
    const persona = personaSchema.parse({
      channelId: 'documentary-deep-currents',
      voice: 'deep',
      tone: 'serious',
      sentenceLength: 'medium',
      vocabulary: 'rich',
      humor: 0.1,
      energy: 0.5,
      narrativeRhythm: 'varied',
      curiosityLevel: 0.8,
    });
    expect(persona.channelId).toBe('documentary-deep-currents');
  });

  it('rejects a persona with out of range humor', () => {
    expect(
      personaSchema.safeParse({
        channelId: 'x',
        voice: 'v',
        tone: 't',
        sentenceLength: 'medium',
        vocabulary: 'neutral',
        humor: 1.5,
        energy: 0.5,
        narrativeRhythm: 'even',
        curiosityLevel: 0.5,
      }).success,
    ).toBe(false);
  });

  it('accepts every story beat type', () => {
    for (const type of STORY_BEAT_TYPES) {
      const beat = storyBeatSchema.parse({ id: `b-${type}`, type, label: type, intent: 'advance the story' });
      expect(beat.type).toBe(type);
    }
  });

  it('accepts every hook type', () => {
    for (const type of HOOK_TYPES) {
      const hook = hookCandidateSchema.parse({
        id: `h-${type}`,
        type,
        text: 'some hook text',
        curiosity: 0.5,
        novelty: 0.5,
        retention: 0.5,
        audienceFit: 0.5,
        overall: 0.5,
      });
      expect(hook.type).toBe(type);
    }
  });

  it('accepts a narrative plan with emotional curve', () => {
    const plan = narrativePlanSchema.parse({
      emotionalCurve: [
        { label: 'hook', intensity: 0.9 },
        { label: 'resolution', intensity: 0.3 },
      ],
      pacing: [{ section: 'opening', sentenceLength: 'short', energy: 0.8 }],
      informationFlow: ['context', 'reveal'],
    });
    expect(plan.emotionalCurve).toHaveLength(2);
  });

  it('accepts a chapter plan with transitions', () => {
    const chapter = chapterPlanSchema.parse({
      id: 'ch-1',
      title: 'Concrete',
      goal: 'explain the chemistry',
      keyFacts: ['claim-fact-1'],
      visualOpportunities: ['underwater scan'],
      narrationGoal: 'teach the mechanism',
      emotionalObjective: 'wonder',
      expectedDurationSec: 180,
      transition: 'Now the mystery deepens.',
    });
    expect(chapter.transition.length).toBeGreaterThan(0);
  });

  it('accepts narration paragraphs with source traceability', () => {
    const paragraph = narrationParagraphSchema.parse({
      text: 'Rome built the aqueducts in 27 BC.',
      sourceIds: ['claim-fact-0'],
      visualCues: ['aqueduct ruins'],
    });
    expect(paragraph.sourceIds).toContain('claim-fact-0');
  });

  it('validates a full script report', () => {
    const report = makeScriptReport();
    expect(scriptReportSchema.safeParse(report).success).toBe(true);
  });

  it('rejects a script report with unversioned schema', () => {
    const report = makeScriptReport();
    const bad = { ...report, schemaVersion: '1' };
    expect(scriptReportSchema.safeParse(bad).success).toBe(false);
  });

  it('validates a review with all 10 metrics', () => {
    const scores: Record<(typeof REVIEW_METRICS)[number] | 'overall', number> = {
      clarity: 0.8,
      flow: 0.8,
      curiosity: 0.8,
      pacing: 0.8,
      factConsistency: 0.8,
      audienceSuitability: 0.8,
      repetition: 0.8,
      transitions: 0.8,
      hookStrength: 0.8,
      endingStrength: 0.8,
      overall: 0.8,
    };
    const review = scriptReviewSchema.parse({
      schemaVersion: '1.0.0',
      scriptId: 'script-1',
      scores,
      issues: [{ type: 'weak-hook', severity: 'low', detail: 'hook could be sharper' }],
      passed: true,
      revision: 0,
    });
    expect(review.scores.overall).toBe(0.8);
    expect(REVIEW_METRICS).toHaveLength(10);
    expect(REVIEW_ISSUES).toHaveLength(7);
  });
});

function styleFixture(id: string) {
  return {
    id,
    name: id,
    tone: 'serious',
    sentenceLength: 'medium',
    vocabulary: 'neutral',
    humor: 0.2,
    energy: 0.5,
    rhythm: 'varied',
    curiosity: 0.7,
    musicMood: 'ambient',
    openers: ['Imagine this'],
    closer: 'Stay curious.',
    wordsPerMinute: 150,
  };
}
