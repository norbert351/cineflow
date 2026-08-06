import type { HookCandidate, HookType, ResearchReport } from '@cineflow/shared';

/**
 * Hook generator. Produces multiple hooks of different types from the
 * research report, then scores each by curiosity, novelty, predicted
 * retention, and audience fit. The strongest hook wins; all candidates
 * are kept so the creative director can override.
 */

export interface HookContext {
  /** Target audience description, used for fit scoring. */
  audience?: string;
  /** Style curiosity level 0..1, shifts the preference. */
  curiosityLevel?: number;
}

const QUESTION_OPENERS = ['What if', 'Why did', 'How did', 'What really happened when'];
const CONTRADICTION_OPENERS = ['Experts still disagree on', 'Conventional wisdom says, but', 'The textbooks got it wrong about'];
const MYSTERY_OPENERS = ['The mystery of', 'No one knows why', 'Hidden for centuries,'];
const UNEXPECTED_OPENERS = ['Few people realize that', 'Surprisingly,', 'Counter to intuition,'];
const PROBLEM_OPENERS = ['The problem with', 'What nobody tells you about', 'The hard truth about'];
const NARRATIVE_OPENERS = ['It began with', 'Imagine standing at', 'Follow the story of'];
const STATISTICS_OPENERS = ['Here is the number that matters', 'The data shows', 'Nearly everyone misses'];
const CURIOSITY_OPENERS = ['The strangest part is', 'Nobody talks about', 'What if everything you know is'];

const HOOK_BUILDERS: Array<{ type: HookType; build: (report: ResearchReport) => string | null }> = [
  {
    type: 'question',
    build: (report) => {
      const question = report.questionsRaised[0];
      if (!question) return null;
      const stripped = question.replace(/^Is it true that /i, '').replace(/\?$/, '').trim();
      return `${pick(QUESTION_OPENERS)} ${stripped}?`;
    },
  },
  {
    type: 'contradiction',
    build: (report) => {
      const contradicted = report.verdicts.find((v) => v.status === 'contradicted');
      if (!contradicted) return null;
      return `${pick(CONTRADICTION_OPENERS)} ${report.topic}.`;
    },
  },
  {
    type: 'mystery',
    build: (report) => {
      const gap = report.knowledgeGaps[0];
      if (!gap) return null;
      return `${pick(MYSTERY_OPENERS)} ${report.topic}.`;
    },
  },
  {
    type: 'unexpected-fact',
    build: (report) => {
      const fact = report.interestingFacts[0];
      if (!fact) return null;
      return `${pick(UNEXPECTED_OPENERS)} ${fact.statement}.`;
    },
  },
  {
    type: 'problem',
    build: (report) => {
      const gap = report.knowledgeGaps[0];
      if (!gap) return null;
      return `${pick(PROBLEM_OPENERS)} ${report.topic} is that ${gap.toLowerCase()}.`;
    },
  },
  {
    type: 'narrative',
    build: (report) => {
      const beat = report.suggestedStoryArc[0] ?? '';
      return `${pick(NARRATIVE_OPENERS)} ${report.topic.toLowerCase()} ${beat.toLowerCase()}.`;
    },
  },
  {
    type: 'statistics',
    build: (report) => {
      const timeline = report.timeline[0];
      if (!timeline) return null;
      return `${pick(STATISTICS_OPENERS)} ${timeline.date}: ${timeline.label}.`;
    },
  },
  {
    type: 'curiosity',
    build: (report) => {
      const hook = report.viewerHooks[0];
      if (!hook) return null;
      return `${pick(CURIOSITY_OPENERS)} ${hook.toLowerCase()}.`;
    },
  },
];

/** Generate one candidate per hook type that has material. */
export function generateHooks(report: ResearchReport, context: HookContext = {}): HookCandidate[] {
  const candidates: HookCandidate[] = [];
  for (const builder of HOOK_BUILDERS) {
    const text = builder.build(report);
    if (!text) continue;
    candidates.push(scoreHook(report, builder.type, text, context));
  }
  return candidates.sort((a, b) => b.overall - a.overall);
}

/** Deterministic source anchors for a hook type. */
function sourceIdsFor(report: ResearchReport, type: HookType): string[] {
  switch (type) {
    case 'question':
      return report.importantFacts.slice(0, 2).map((f) => f.id);
    case 'contradiction':
      return report.verdicts.filter((v) => v.status === 'contradicted').map((v) => v.claimId);
    case 'mystery':
      return report.knowledgeGaps.length > 0 ? ['gap-0'] : [];
    case 'unexpected-fact':
      return report.interestingFacts.slice(0, 2).map((f) => f.id);
    case 'problem':
      return report.knowledgeGaps.length > 0 ? ['gap-0'] : [];
    case 'narrative':
      return report.citations.slice(0, 2).map((c) => c.sourceId);
    case 'statistics':
      return report.timeline.slice(0, 1).flatMap((t) => t.citationIds);
    case 'curiosity':
      return report.citations.slice(0, 1).map((c) => c.sourceId);
  }
}

/** Score a single hook candidate on the four axes. */
export function scoreHook(
  report: ResearchReport,
  type: HookType,
  text: string,
  context: HookContext = {},
): HookCandidate {
  const curiosity = clamp01(
    0.5 +
      (type === 'curiosity' || type === 'mystery' ? 0.3 : 0) +
      (type === 'question' ? 0.2 : 0) +
      (context.curiosityLevel ?? 0.5) * 0.2,
  );
  const novelty = clamp01(
    0.4 + (type === 'unexpected-fact' || type === 'contradiction' ? 0.3 : 0) + (type === 'statistics' ? 0.2 : 0),
  );
  const retention = clamp01(0.4 + curiosity * 0.4 + (type === 'mystery' ? 0.2 : 0));
  const audienceFit = clamp01(0.6 + (text.toLowerCase().includes(report.topic.toLowerCase()) ? 0.2 : 0));
  const overall = clamp01(curiosity * 0.35 + novelty * 0.25 + retention * 0.25 + audienceFit * 0.15);

  return {
    id: `hook-${type}`,
    type,
    text,
    curiosity,
    novelty,
    retention,
    audienceFit,
    overall,
    sourceIds: sourceIdsFor(report, type),
  };
}

function pick(options: readonly string[]): string {
  return options[0] ?? '';
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}
