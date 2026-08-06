import type { ReviewMetric, ReviewScores, ScriptIssue, ScriptReport } from '@cineflow/shared';
import type { Persona } from '@cineflow/shared';

/**
 * Narrative reviewer and quality evaluator. Scores a script on the ten
 * review metrics, detects issues, and decides pass or revise. Every
 * check is deterministic: unsupported facts are detected by comparing
 * narration source anchors against the report citations and claims.
 */

export interface ReviewContext {
  /** Persona used to generate the script, for suitability checks. */
  persona: Persona;
  /** Pass threshold 0..1. Defaults to 0.8 (channel quality gate 8/10). */
  threshold?: number;
  /** Known claim ids from the research report. */
  knownClaims: readonly string[];
  /** Known citation source ids from the research report. */
  knownSources: readonly string[];
}

export interface Evaluation {
  scores: ReviewScores;
  issues: ScriptIssue[];
  passed: boolean;
}

/** Weight of each metric in the overall score. */
const METRIC_WEIGHTS: Record<ReviewMetric, number> = {
  clarity: 0.12,
  flow: 0.1,
  curiosity: 0.12,
  pacing: 0.1,
  factConsistency: 0.18,
  audienceSuitability: 0.1,
  repetition: 0.08,
  transitions: 0.08,
  hookStrength: 0.08,
  endingStrength: 0.04,
};

/**
 * Evaluate a script report against the review metrics. Pure function:
 * same script, same context, same scores.
 */
export function evaluateScript(report: ScriptReport, context: ReviewContext): Evaluation {
  const issues: ScriptIssue[] = [];
  const narration = report.narration.flatMap((chapter) => chapter.paragraphs);

  const clarity = scoreClarity(report, issues);
  const flow = scoreFlow(report, issues);
  const curiosity = scoreCuriosity(report, context, issues);
  const pacing = scorePacing(report, issues);
  const factConsistency = scoreFactConsistency(report, context, issues);
  const audienceSuitability = scoreAudienceFit(report, context.persona, issues);
  const repetition = scoreRepetition(narration.map((p) => p.text), issues);
  const transitions = scoreTransitions(report, issues);
  const hookStrength = report.selectedHook.overall;
  const endingStrength = scoreEnding(report, issues);

  const overall = clamp01(
    clarity * METRIC_WEIGHTS.clarity +
      flow * METRIC_WEIGHTS.flow +
      curiosity * METRIC_WEIGHTS.curiosity +
      pacing * METRIC_WEIGHTS.pacing +
      factConsistency * METRIC_WEIGHTS.factConsistency +
      audienceSuitability * METRIC_WEIGHTS.audienceSuitability +
      repetition * METRIC_WEIGHTS.repetition +
      transitions * METRIC_WEIGHTS.transitions +
      hookStrength * METRIC_WEIGHTS.hookStrength +
      endingStrength * METRIC_WEIGHTS.endingStrength,
  );

  const threshold = context.threshold ?? 0.8;
  const hasHighSeverity = issues.some((i) => i.severity === 'high');
  const passed = overall >= threshold && !hasHighSeverity;

  const scores: ReviewScores = {
    clarity,
    flow,
    curiosity,
    pacing,
    factConsistency,
    audienceSuitability,
    repetition,
    transitions,
    hookStrength,
    endingStrength,
    overall,
  };

  return { scores, issues, passed };
}

function scoreClarity(report: ScriptReport, issues: ScriptIssue[]): number {
  const sentences = report.narration.flatMap((c) => c.paragraphs.flatMap((p) => p.text.split(/(?<=[.!?])\s+/)));
  if (sentences.length === 0) return 0;
  const avgWords = sentences.reduce((a, s) => a + s.split(/\s+/).length, 0) / sentences.length;
  // 8-20 words per sentence is the clear zone; farther is worse.
  const score = clamp01(1 - Math.abs(avgWords - 14) / 20);
  if (avgWords > 24) {
    issues.push({
      type: 'slow-pacing',
      severity: 'medium',
      detail: `Average sentence length ${avgWords.toFixed(1)} words is long for narration`,
      location: 'narration',
    });
  }
  return score;
}

function scoreFlow(report: ScriptReport, issues: ScriptIssue[]): number {
  const chapters = report.narration;
  if (chapters.length <= 1) return 0.8;
  // Flow drops when chapters have wildly different sizes or no transition.
  const sizes = chapters.map((c) => c.paragraphs.reduce((a, p) => a + p.text.split(/\s+/).length, 0));
  const max = Math.max(...sizes);
  const min = Math.min(...sizes);
  const balance = max > 0 ? min / max : 0;
  const transitions = report.transitionNotes.length;
  const score = clamp01(balance * 0.5 + Math.min(1, transitions / chapters.length) * 0.5);
  if (transitions < chapters.length - 1) {
    issues.push({
      type: 'awkward-transition',
      severity: 'low',
      detail: `Missing transition notes: ${transitions} for ${chapters.length} chapters`,
      location: 'transitionNotes',
    });
  }
  return score;
}

function scoreCuriosity(report: ScriptReport, context: ReviewContext, issues: ScriptIssue[]): number {
  const hook = report.selectedHook;
  const base = hook.curiosity * 0.6 + hook.overall * 0.4;
  const questions = report.narration.flatMap((c) => c.paragraphs).filter((p) => /\?$/.test(p.text.trim())).length;
  const score = clamp01(base * 0.8 + Math.min(1, questions) * 0.2 + context.persona.curiosityLevel * 0.1);
  if (hook.curiosity < 0.4) {
    issues.push({
      type: 'weak-hook',
      severity: 'medium',
      detail: `Hook curiosity ${hook.curiosity.toFixed(2)} is below 0.4`,
      location: 'selectedHook',
    });
  }
  return score;
}

function scorePacing(report: ScriptReport, issues: ScriptIssue[]): number {
  const chapters = report.narration;
  if (chapters.length === 0) return 0.5;
  const durations = chapters.map((c) =>
    c.paragraphs.reduce((a, p) => a + Math.ceil(p.text.split(/\s+/).length / 3), 0),
  );
  const total = durations.reduce((a, b) => a + b, 0) || 1;
  const variance = durations.reduce((a, d) => a + Math.abs(d / total - 1 / durations.length), 0) / durations.length;
  const score = clamp01(1 - variance * 3);
  if (variance > 0.5) {
    issues.push({
      type: 'poor-emotional-flow',
      severity: 'low',
      detail: `Chapter pacing variance ${variance.toFixed(2)} is high`,
      location: 'narration',
    });
  }
  return score;
}

function scoreFactConsistency(report: ScriptReport, context: ReviewContext, issues: ScriptIssue[]): number {
  const allParagraphs = report.narration.flatMap((c) => c.paragraphs);
  if (allParagraphs.length === 0) return 0;
  const claimSet = new Set(context.knownClaims);
  const sourceSet = new Set(context.knownSources);
  let anchored = 0;
  for (const paragraph of allParagraphs) {
    const ids = paragraph.sourceIds ?? [];
    if (ids.length > 0 && ids.every((id) => claimSet.has(id) || sourceSet.has(id) || id.startsWith('gap-'))) {
      anchored += 1;
    } else if (ids.length === 0) {
      // unsourced narration is a hard failure
      issues.push({
        type: 'unsupported-fact',
        severity: 'high',
        detail: `Paragraph without research anchors: ${paragraph.text.slice(0, 60)}`,
        location: 'narration',
      });
    } else {
      issues.push({
        type: 'unsupported-fact',
        severity: 'high',
        detail: `Paragraph references unknown source ids: ${ids.join(', ')}`,
        location: 'narration',
      });
    }
  }
  return anchored / allParagraphs.length;
}

function scoreAudienceFit(report: ScriptReport, persona: Persona, issues: ScriptIssue[]): number {
  const hook = report.selectedHook;
  const fit = hook.audienceFit;
  const energyGap = Math.abs(report.selectedHook.retention - persona.energy);
  const score = clamp01(fit * 0.7 + (1 - energyGap) * 0.3);
  if (fit < 0.4) {
    issues.push({
      type: 'weak-hook',
      severity: 'low',
      detail: `Hook audience fit ${fit.toFixed(2)} is below 0.4`,
      location: 'selectedHook',
    });
  }
  return score;
}

function scoreRepetition(texts: readonly string[], issues: ScriptIssue[]): number {
  if (texts.length < 2) return 1;
  const seen = new Map<string, number>();
  for (const text of texts) {
    const key = text.toLowerCase().trim();
    seen.set(key, (seen.get(key) ?? 0) + 1);
  }
  let repeated = 0;
  for (const count of seen.values()) {
    if (count > 1) repeated += count - 1;
  }
  const score = clamp01(1 - repeated / texts.length);
  if (repeated > 0) {
    issues.push({
      type: 'repeated-wording',
      severity: 'medium',
      detail: `${repeated} duplicated paragraph(s) detected`,
      location: 'narration',
    });
  }
  return score;
}

function scoreTransitions(report: ScriptReport, issues: ScriptIssue[]): number {
  const chapterCount = report.narration.length;
  if (chapterCount <= 1) return 1;
  const notes = report.transitionNotes.length;
  const chapterTransitions = report.chapterBreakdown.filter((c) => c.transition.length > 0).length;
  const score = clamp01(Math.min(1, (notes + chapterTransitions) / (chapterCount * 2)));
  if (score < 0.5) {
    issues.push({
      type: 'awkward-transition',
      severity: 'medium',
      detail: `Transitions cover ${score.toFixed(2)} of expected chapter boundaries`,
      location: 'transitionNotes',
    });
  }
  return score;
}

function scoreEnding(report: ScriptReport, issues: ScriptIssue[]): number {
  const hasCta = report.storyBeats.some((b) => b.type === 'call-to-action');
  const hasEnding = report.storyBeats.some((b) => b.type === 'ending');
  const score = clamp01((hasEnding ? 0.6 : 0) + (hasCta ? 0.4 : 0));
  if (!hasEnding) {
    issues.push({
      type: 'weak-ending',
      severity: 'medium',
      detail: 'No ending beat in story beats',
      location: 'storyBeats',
    });
  }
  return score;
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}
