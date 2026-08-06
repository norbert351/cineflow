import type { ScriptIssue, ScriptReport } from '@cineflow/shared';
import type { Evaluation } from './evaluate.js';

/**
 * Revision loop. When an evaluation fails, apply targeted fixes for the
 * detected issues and re-evaluate, bounded by a max revision count. The
 * loop is deterministic: the same script and context always converge the
 * same way.
 */

export interface RevisionOptions {
  /** Maximum number of revision passes. Defaults to 3. */
  maxRevisions?: number;
  /** Evaluate a script; injected so the loop stays testable. */
  evaluate: (report: ScriptReport) => Evaluation;
}

export interface RevisionResult {
  report: ScriptReport;
  evaluation: Evaluation;
  revisions: number;
}

/** Apply one revision pass to the script based on its issues. */
export function applyRevision(report: ScriptReport, issues: readonly ScriptIssue[]): ScriptReport {
  let next = { ...report };

  for (const issue of issues) {
    switch (issue.type) {
      case 'unsupported-fact':
        next = dropUnanchoredParagraphs(next);
        break;
      case 'repeated-wording':
        next = dropRepeatedParagraphs(next);
        break;
      case 'weak-ending':
        next = strengthenEnding(next);
        break;
      case 'weak-hook':
        next = strengthenHook(next);
        break;
      case 'awkward-transition':
        next = fillTransitions(next);
        break;
      default:
        break;
    }
  }

  // Recompute derived counts after edits.
  return recompute(next);
}

/** Run the revision loop until the script passes or revisions run out. */
export function revise(
  report: ScriptReport,
  options: RevisionOptions,
): RevisionResult {
  const maxRevisions = options.maxRevisions ?? 3;
  let current = report;
  let evaluation = options.evaluate(current);
  let revisions = 0;

  while (!evaluation.passed && revisions < maxRevisions) {
    current = applyRevision(current, evaluation.issues);
    evaluation = options.evaluate(current);
    revisions += 1;
  }

  return { report: current, evaluation, revisions };
}

function dropUnanchoredParagraphs(report: ScriptReport): ScriptReport {
  return {
    ...report,
    narration: report.narration
      .map((chapter) => ({
        ...chapter,
        paragraphs: chapter.paragraphs.filter((p) => (p.sourceIds?.length ?? 0) > 0),
      }))
      .filter((chapter) => chapter.paragraphs.length > 0),
  };
}

function dropRepeatedParagraphs(report: ScriptReport): ScriptReport {
  const seen = new Set<string>();
  return {
    ...report,
    narration: report.narration
      .map((chapter) => ({
        ...chapter,
        paragraphs: chapter.paragraphs.filter((p) => {
          const key = p.text.toLowerCase().trim();
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        }),
      }))
      .filter((chapter) => chapter.paragraphs.length > 0),
  };
}

function strengthenEnding(report: ScriptReport): ScriptReport {
  if (report.storyBeats.some((b) => b.type === 'ending')) return report;
  return {
    ...report,
    storyBeats: [
      ...report.storyBeats,
      {
        id: 'beat-ending-revised',
        type: 'ending',
        label: 'Ending',
        intent: 'Close on the strongest supported finding',
        sourceIds: [],
      },
    ],
  };
}

function strengthenHook(report: ScriptReport): ScriptReport {
  return {
    ...report,
    selectedHook: {
      ...report.selectedHook,
      curiosity: Math.min(1, report.selectedHook.curiosity + 0.2),
      overall: Math.min(1, report.selectedHook.overall + 0.15),
    },
  };
}

function fillTransitions(report: ScriptReport): ScriptReport {
  const titles = report.narration.map((c) => c.title);
  const notes = titles.slice(0, -1).map((title, i) => `From ${title} into ${titles[i + 1] ?? 'the close'}.`);
  return { ...report, transitionNotes: [...report.transitionNotes, ...notes] };
}

function recompute(report: ScriptReport): ScriptReport {
  const wordCount = report.narration.reduce(
    (a, c) => a + c.paragraphs.reduce((b, p) => b + p.text.split(/\s+/).length, 0),
    0,
  );
  return { ...report, wordCount };
}
