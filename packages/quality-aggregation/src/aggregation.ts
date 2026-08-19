import type { AffectedRegion, QaApprovalStatus, QaCategory, QaConfig, QaGateDecision, QaGateName, QaGateResult, QualityIssue, QualityScores, RevisionDecision, RevisionTargetStage } from '@cineflow/shared';
import { QA_GATE_NAMES, SEVERITY_WEIGHTS } from '@cineflow/shared';

/**
 * Quality aggregation turns issues into scores, per-gate decisions, a
 * two-dimensional verdict (technical validity vs viewer quality), a targeted
 * revision plan and an approval state.
 *
 * Rules (production validation fix):
 * - any CRITICAL issue rejects the production
 * - HIGH issues above the configured threshold fail technical validity
 * - every quality gate (CONTENT/NARRATION/VISUAL/AUDIO/CREATIVE/RETENTION/
 *   FINAL) must pass for viewer quality; a zero score in a required category
 *   blocks approval unconditionally
 * - PASS requires BOTH technical validity AND viewer quality; a production
 *   that is technically valid but fails viewer quality is TECHNICALLY_VALID
 *   (revision required), never PASS
 * - the revision targets only the affected regions and the responsible plans,
 *   and always names at least one target stage
 * - the revision loop is bounded by maxRevisions
 */

export const CATEGORY_WEIGHTS: Record<QaCategory, number> = {
  technical: 0.14,
  visual: 0.14,
  narration: 0.14,
  audio: 0.09,
  caption: 0.09,
  creative: 0.14,
  pacing: 0.09,
  retention: 0.09,
  editorial: 0.08,
};

export const SCORE_FOR_CATEGORY: Record<QaCategory, keyof QualityScores> = {
  technical: 'technical',
  visual: 'visual',
  narration: 'narrationAlignment',
  audio: 'audio',
  caption: 'caption',
  creative: 'creative',
  pacing: 'pacing',
  retention: 'retentionPotential',
  editorial: 'editorial',
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Category score: 10 minus severity-weighted deductions, floored by criticals. */
export function scoreCategory(issues: QualityIssue[], category: QaCategory): number {
  const inCategory = issues.filter((issue) => issue.category === category);
  let score = 10;
  for (const issue of inCategory) {
    score -= SEVERITY_WEIGHTS[issue.severity];
  }
  const hasCritical = inCategory.some((issue) => issue.severity === 'critical');
  // A critical failure in a category must remain visible: cap at 4.
  if (hasCritical) score = Math.min(score, 4);
  return clamp(Math.round(score * 10) / 10, 0, 10);
}

export function scoreTechnical(issues: QualityIssue[]): number {
  return scoreCategory(issues, 'technical');
}

export function computeScores(issues: QualityIssue[]): QualityScores {
  const technical = scoreTechnical(issues);
  const visual = scoreCategory(issues, 'visual');
  const narrationAlignment = scoreCategory(issues, 'narration');
  const audio = scoreCategory(issues, 'audio');
  const caption = scoreCategory(issues, 'caption');
  const creative = scoreCategory(issues, 'creative');
  const pacing = scoreCategory(issues, 'pacing');
  const retentionPotential = scoreCategory(issues, 'retention');
  const editorial = scoreCategory(issues, 'editorial');

  const weighted =
    technical * CATEGORY_WEIGHTS.technical +
    visual * CATEGORY_WEIGHTS.visual +
    narrationAlignment * CATEGORY_WEIGHTS.narration +
    audio * CATEGORY_WEIGHTS.audio +
    caption * CATEGORY_WEIGHTS.caption +
    creative * CATEGORY_WEIGHTS.creative +
    pacing * CATEGORY_WEIGHTS.pacing +
    retentionPotential * CATEGORY_WEIGHTS.retention +
    editorial * CATEGORY_WEIGHTS.editorial;

  const criticalCount = issues.filter((issue) => issue.severity === 'critical').length;
  let overall = weighted;
  if (criticalCount > 0) overall = Math.min(overall, 4);
  return {
    technical,
    visual,
    narrationAlignment,
    audio,
    caption,
    creative,
    pacing,
    retentionPotential,
    editorial,
    overall: Math.round(overall * 100) / 100,
  };
}

/** Category that a gate evaluates (CONTENT covers caption+pacing; FINAL covers the aggregate). */
const CATEGORY_FOR_GATE: Record<QaGateName, QaCategory[]> = {
  TECHNICAL: ['technical'],
  CONTENT: ['caption', 'pacing'],
  NARRATION: ['narration'],
  VISUAL: ['visual'],
  AUDIO: ['audio'],
  CREATIVE: ['creative'],
  RETENTION: ['retention'],
  EDITORIAL: ['editorial'],
  FINAL: ['visual', 'audio', 'caption', 'creative', 'narration', 'pacing', 'retention', 'editorial', 'technical'],
};

function gateScore(gate: QaGateName, scores: QualityScores): number {
  switch (gate) {
    case 'TECHNICAL':
      return scores.technical;
    case 'CONTENT':
      return Math.min(scores.caption, scores.pacing);
    case 'NARRATION':
      return scores.narrationAlignment;
    case 'VISUAL':
      return scores.visual;
    case 'AUDIO':
      return scores.audio;
    case 'CREATIVE':
      return scores.creative;
    case 'RETENTION':
      return scores.retentionPotential;
    case 'EDITORIAL':
      return scores.editorial ?? 10;
    case 'FINAL':
      return scores.overall;
  }
}

function gateMinimum(gate: QaGateName, config: QaConfig): number {
  switch (gate) {
    case 'TECHNICAL':
      return config.gateTechnicalMin;
    case 'CONTENT':
      return config.gateContentMin;
    case 'NARRATION':
      return config.gateNarrationMin;
    case 'VISUAL':
      return config.gateVisualMin;
    case 'AUDIO':
      return config.gateAudioMin;
    case 'CREATIVE':
      return config.gateCreativeMin;
    case 'RETENTION':
      return config.gateRetentionMin;
    case 'EDITORIAL':
      return config.gateEditorialMin;
    case 'FINAL':
      return config.minOverallScore;
  }
}

/** Non-low issues in the categories a gate evaluates. */
function blockingIssuesFor(gate: QaGateName, issues: QualityIssue[]): QualityIssue[] {
  const categories = CATEGORY_FOR_GATE[gate];
  return issues.filter((issue) => categories.includes(issue.category) && issue.severity !== 'low');
}

/**
 * Evaluate every hard gate. A zero score in a required category blocks the
 * gate unconditionally, even if the configured minimum is lower.
 */
export function evaluateGates(issues: QualityIssue[], scores: QualityScores, config: QaConfig): QaGateResult[] {
  const zeroBlock = new Set<QaCategory>(config.zeroScoreBlockCategories);
  return QA_GATE_NAMES.map((gate) => {
    const score = gateScore(gate, scores);
    const threshold = gateMinimum(gate, config);
    const blocking = blockingIssuesFor(gate, issues);
    let passed = score >= threshold;
    // Unconditional block: a required category at zero can never pass.
    if (score === 0 && CATEGORY_FOR_GATE[gate].some((category) => zeroBlock.has(category))) {
      passed = false;
    }
    return {
      gate,
      score,
      threshold,
      passed,
      blockingIssueIds: passed ? [] : blocking.slice(0, 12).map((issue) => issue.issueId),
    };
  });
}

export interface GateResult {
  decision: QaGateDecision;
  technicalValidity: 'PASS' | 'FAIL';
  viewerQuality: 'PASS' | 'FAIL';
  gates: QaGateResult[];
  reasons: string[];
}

/**
 * Two-dimensional gate: technical validity ("does the MP4 work") and viewer
 * quality ("is this actually a good video"). PASS requires both. A clean
 * render with failing quality is TECHNICALLY_VALID, never PASS.
 */
export function decideGate(issues: QualityIssue[], scores: QualityScores, config: QaConfig): GateResult {
  const gates = evaluateGates(issues, scores, config);
  const reasons: string[] = [];

  const criticals = issues.filter((issue) => issue.severity === 'critical');
  if (criticals.length > 0) {
    return {
      decision: 'REJECTED',
      technicalValidity: 'FAIL',
      viewerQuality: 'FAIL',
      gates,
      reasons: [`${criticals.length} critical issue(s): ` + criticals.map((issue) => issue.category + ' ' + issue.issueId).join(', ')],
    };
  }

  const highs = issues.filter((issue) => issue.severity === 'high');
  const technicalHighs = highs.filter((issue) => issue.category === 'technical');
  const technicalGate = gates.find((gate) => gate.gate === 'TECHNICAL')!;
  // Technical validity = "does the MP4 work": only TECHNICAL-category defects
  // and the technical gate count against it. High issues in other categories
  // are quality defects, not render failures.
  const technicalValidity: 'PASS' | 'FAIL' =
    technicalHighs.length <= config.maxHighIssues && technicalGate.passed ? 'PASS' : 'FAIL';

  if (highs.length > config.maxHighIssues) {
    reasons.push(`${highs.length} high issue(s) exceeds the threshold of ${config.maxHighIssues}`);
    return { decision: 'REVISION_REQUIRED', technicalValidity, viewerQuality: 'FAIL', gates, reasons };
  }
  if (!technicalGate.passed) {
    reasons.push(`technical gate score ${technicalGate.score} below the minimum ${technicalGate.threshold}`);
    return { decision: 'REVISION_REQUIRED', technicalValidity: 'FAIL', viewerQuality: 'FAIL', gates, reasons };
  }

  const qualityGates = gates.filter((gate) => gate.gate !== 'TECHNICAL');
  const failing = qualityGates.filter((gate) => !gate.passed);
  const viewerQuality: 'PASS' | 'FAIL' = failing.length === 0 ? 'PASS' : 'FAIL';

  if (viewerQuality === 'FAIL') {
    reasons.push(failing.map((gate) => `${gate.gate} gate score ${gate.score} below the minimum ${gate.threshold}`).join('; '));
    return { decision: 'TECHNICALLY_VALID', technicalValidity: 'PASS', viewerQuality: 'FAIL', gates, reasons };
  }

  return { decision: 'PASS', technicalValidity: 'PASS', viewerQuality: 'PASS', gates, reasons: ['technical validity and viewer quality both pass'] };
}

const STAGE_BY_CATEGORY: Record<QaCategory, RevisionTargetStage> = {
  technical: 'renderer',
  visual: 'visual-plan',
  narration: 'timeline-plan',
  audio: 'edit-plan',
  caption: 'timeline-plan',
  creative: 'edit-plan',
  pacing: 'edit-plan',
  retention: 'edit-plan',
  editorial: 'edit-plan',
};

/** Region of an issue, refined with the scene id when one matches. */
function regionFor(issue: QualityIssue, sceneAt: (ms: number) => string | undefined): AffectedRegion {
  return {
    startMs: issue.startMs,
    endMs: issue.endMs,
    sceneId: sceneAt((issue.startMs + issue.endMs) / 2),
  };
}

/**
 * Build the targeted revision decision. Actionable issues are high/critical
 * issues plus non-low issues in the categories of failing gates, so an
 * aggregate-only quality failure still names the responsible plans and the
 * affected regions. The result always names at least one target stage.
 */
export function buildRevisionDecision(
  issues: QualityIssue[],
  decision: QaGateDecision,
  config: QaConfig,
  options: {
    revisionNumber?: number;
    previousOverall?: number;
    sceneAt?: (ms: number) => string | undefined;
    scores?: QualityScores;
    gates?: QaGateResult[];
  } = {},
): RevisionDecision {
  if (decision === 'PASS' || decision === 'REJECTED') {
    return { required: false, revisionNumber: options.revisionNumber ?? 0, targetStages: [], affectedRegions: [], reason: '', recommendedActions: [] };
  }
  const sceneAt = options.sceneAt ?? (() => undefined);

  let actionable = issues.filter((issue) => issue.severity === 'high' || issue.severity === 'critical');

  // Aggregate/quality failures: include non-low issues in failing gate categories.
  const gates = options.gates ?? (options.scores ? evaluateGates(issues, options.scores, config) : []);
  const failingCategories = new Set<QaCategory>();
  for (const gate of gates) {
    if (!gate.passed) {
      for (const category of CATEGORY_FOR_GATE[gate.gate]) failingCategories.add(category);
    }
  }
  if (failingCategories.size > 0) {
    actionable = [
      ...actionable,
      ...issues.filter((issue) => failingCategories.has(issue.category) && issue.severity !== 'low' && !actionable.includes(issue)),
    ];
  }

  const targetStages = Array.from(new Set(actionable.map((issue) => STAGE_BY_CATEGORY[issue.category]))).filter((stage): stage is RevisionTargetStage => stage !== undefined);
  // Aggregate failures map to the quality categories even when no individual
  // issue was classified above low; name the responsible stages explicitly.
  if (targetStages.length === 0 && failingCategories.size > 0) {
    for (const category of failingCategories) {
      const stage = STAGE_BY_CATEGORY[category];
      if (stage && !targetStages.includes(stage)) targetStages.push(stage);
    }
  }
  const affectedRegions = actionable.map((issue) => regionFor(issue, sceneAt));
  const reasons = actionable.slice(0, 5).map((issue) => `${issue.category}: ${issue.description}`);
  const revisionNumber = options.revisionNumber ?? 0;
  return {
    required: true,
    revisionNumber,
    targetStages,
    affectedRegions,
    reason:
      (reasons.length > 0 ? 'targeted revision: ' + reasons.join('; ') : 'quality gates failed: ' + gates.filter((gate) => !gate.passed).map((gate) => gate.gate).join(', ')),
    recommendedActions: actionable.slice(0, 5).map((issue) => issue.recommendedAction),
    previousOverall: options.previousOverall,
  };
}

/** Approval state, honouring the optional human-approval gate. */
export function approvalFor(decision: QaGateDecision, config: QaConfig): QaApprovalStatus {
  if (decision === 'REJECTED') return 'REJECTED';
  if (decision === 'TECHNICALLY_VALID') return 'REVISION_REQUIRED';
  if (decision === 'REVISION_REQUIRED') return 'REVISION_REQUIRED';
  return config.requireHumanApproval ? 'AWAITING_APPROVAL' : 'AUTO_APPROVED';
}

/** Bounded revision loop: never revise past maxRevisions. */
export function shouldContinueRevision(completedRevisions: number, config: QaConfig): boolean {
  return completedRevisions < config.maxRevisions;
}

/**
 * Maps the QA approval state onto the orchestration stage statuses so the
 * render stage handler can wire the report into the existing engine without
 * any orchestration changes. TECHNICALLY_VALID is never Completed.
 */
export function toOrchestrationStatus(approval: QaApprovalStatus): 'Completed' | 'AwaitingApproval' | 'Revising' | 'Failed' {
  switch (approval) {
    case 'AUTO_APPROVED':
      return 'Completed';
    case 'AWAITING_APPROVAL':
      return 'AwaitingApproval';
    case 'REVISION_REQUIRED':
      return 'Revising';
    case 'REJECTED':
      return 'Failed';
  }
}
