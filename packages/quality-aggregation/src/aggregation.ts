import type { AffectedRegion, QaApprovalStatus, QaCategory, QaConfig, QaGateDecision, QualityIssue, QualityScores, RevisionDecision, RevisionTargetStage } from '@cineflow/shared';
import { SEVERITY_WEIGHTS } from '@cineflow/shared';

/**
 * Quality aggregation turns issues into scores, a gate decision, a revision
 * plan and an approval state. Rules:
 * - any CRITICAL issue rejects the production (gate stays visible even when
 *   the aggregate score is high)
 * - HIGH issues above the configured threshold force a revision
 * - the revision targets only the affected regions and the responsible plan
 * - the revision loop is bounded by maxRevisions, infinite loops are impossible
 */

export const CATEGORY_WEIGHTS: Record<QaCategory, number> = {
  technical: 0.15,
  visual: 0.15,
  narration: 0.15,
  audio: 0.1,
  caption: 0.1,
  creative: 0.15,
  pacing: 0.1,
  retention: 0.1,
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

  const weighted =
    technical * CATEGORY_WEIGHTS.technical +
    visual * CATEGORY_WEIGHTS.visual +
    narrationAlignment * CATEGORY_WEIGHTS.narration +
    audio * CATEGORY_WEIGHTS.audio +
    caption * CATEGORY_WEIGHTS.caption +
    creative * CATEGORY_WEIGHTS.creative +
    pacing * CATEGORY_WEIGHTS.pacing +
    retentionPotential * CATEGORY_WEIGHTS.retention;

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
    overall: Math.round(overall * 100) / 100,
  };
}

export interface GateResult {
  decision: QaGateDecision;
  reasons: string[];
}

export function decideGate(issues: QualityIssue[], scores: QualityScores, config: QaConfig): GateResult {
  const criticals = issues.filter((issue) => issue.severity === 'critical');
  if (criticals.length > 0) {
    return {
      decision: 'REJECTED',
      reasons: [`${criticals.length} critical issue(s): ` + criticals.map((issue) => issue.category + ' ' + issue.issueId).join(', ')],
    };
  }
  const highs = issues.filter((issue) => issue.severity === 'high');
  if (highs.length > config.maxHighIssues) {
    return {
      decision: 'REVISION_REQUIRED',
      reasons: [`${highs.length} high issue(s) exceeds the threshold of ${config.maxHighIssues}`],
    };
  }
  if (scores.overall < config.minOverallScore) {
    return {
      decision: 'REVISION_REQUIRED',
      reasons: [`overall score ${scores.overall} below the minimum ${config.minOverallScore}`],
    };
  }
  return { decision: 'PASS', reasons: ['no critical issues, high issues within threshold, overall above minimum'] };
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
};

/** Region of an issue, refined with the scene id when one matches. */
function regionFor(issue: QualityIssue, sceneAt: (ms: number) => string | undefined): AffectedRegion {
  return {
    startMs: issue.startMs,
    endMs: issue.endMs,
    sceneId: sceneAt((issue.startMs + issue.endMs) / 2),
  };
}

export function buildRevisionDecision(
  issues: QualityIssue[],
  decision: QaGateDecision,
  config: QaConfig,
  options: { revisionNumber?: number; previousOverall?: number; sceneAt?: (ms: number) => string | undefined } = {},
): RevisionDecision {
  if (decision !== 'REVISION_REQUIRED') {
    return { required: false, revisionNumber: options.revisionNumber ?? 0, targetStages: [], affectedRegions: [], reason: '', recommendedActions: [] };
  }
  const sceneAt = options.sceneAt ?? (() => undefined);
  const actionable = issues.filter((issue) => issue.severity === 'high' || issue.severity === 'critical');
  const targetStages = Array.from(new Set(actionable.map((issue) => STAGE_BY_CATEGORY[issue.category]))).filter((stage): stage is RevisionTargetStage => stage !== undefined);
  const affectedRegions = actionable.map((issue) => regionFor(issue, sceneAt));
  const reasons = actionable.slice(0, 5).map((issue) => `${issue.category}: ${issue.description}`);
  const revisionNumber = options.revisionNumber ?? 0;
  return {
    required: true,
    revisionNumber,
    targetStages,
    affectedRegions,
    reason: 'high/critical issues require a targeted revision: ' + reasons.join('; '),
    recommendedActions: actionable.slice(0, 5).map((issue) => issue.recommendedAction),
    previousOverall: options.previousOverall,
  };
}

/** Approval state, honouring the optional human-approval gate. */
export function approvalFor(decision: QaGateDecision, config: QaConfig): QaApprovalStatus {
  if (decision === 'REJECTED') return 'REJECTED';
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
 * any orchestration changes.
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
