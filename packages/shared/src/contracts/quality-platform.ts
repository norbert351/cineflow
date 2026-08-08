import { z } from 'zod';

/**
 * Phase 12: Video Quality Assurance and Film Critic contracts.
 *
 * The Film Critic evaluates the ACTUAL rendered video against the approved
 * production intent (CreativeBlueprint, ScenePlan, VisualPlan, TimelinePlan,
 * EditPlan). Planning systems decide what should happen, rendering systems
 * execute those decisions, and this platform verifies what actually happened
 * in the delivered artifact. A technically valid MP4 is never assumed to be
 * a good video.
 */

// ---------------------------------------------------------------------------
// Categories and severities
// ---------------------------------------------------------------------------

export const QA_CATEGORIES = [
  'technical',
  'visual',
  'audio',
  'narration',
  'caption',
  'creative',
  'pacing',
  'retention',
] as const;

export type QaCategory = (typeof QA_CATEGORIES)[number];

export const QA_SEVERITIES = ['low', 'medium', 'high', 'critical'] as const;

export type QaSeverity = (typeof QA_SEVERITIES)[number];

export const SEVERITY_WEIGHTS: Record<QaSeverity, number> = {
  low: 0.4,
  medium: 1.2,
  high: 2.5,
  critical: 4.0,
};

export const qualityEvidenceSchema = z
  .object({
    method: z.string().min(1),
    detail: z.string().min(1),
    data: z.record(z.string(), z.unknown()).optional(),
  })
  .strict();

export type QualityEvidence = z.infer<typeof qualityEvidenceSchema>;

/**
 * Every issue carries the full diagnosis: where it is, what was expected,
 * what actually happened, the evidence behind it, how confident we are, and
 * the recommended action. Nothing is reported without evidence.
 */
export const qualityIssueSchema = z
  .object({
    issueId: z.string().min(1),
    category: z.enum(QA_CATEGORIES),
    severity: z.enum(QA_SEVERITIES),
    startMs: z.number().nonnegative(),
    endMs: z.number().nonnegative(),
    description: z.string().min(1),
    evidence: qualityEvidenceSchema,
    expectedBehavior: z.string().min(1),
    actualBehavior: z.string().min(1),
    source: z.string().min(1),
    confidence: z.number().min(0).max(1),
    recommendedAction: z.string().min(1),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.endMs < value.startMs) {
      ctx.addIssue({ code: 'custom', message: 'endMs must be >= startMs', path: ['endMs'] });
    }
  });

export type QualityIssue = z.infer<typeof qualityIssueSchema>;

// ---------------------------------------------------------------------------
// Scores
// ---------------------------------------------------------------------------

export const QUALITY_SCORE_KEYS = [
  'technical',
  'visual',
  'narrationAlignment',
  'audio',
  'caption',
  'creative',
  'pacing',
  'retentionPotential',
  'overall',
] as const;

export type QualityScoreKey = (typeof QUALITY_SCORE_KEYS)[number];

export const qualityScoresSchema = z
  .object({
    technical: z.number().min(0).max(10),
    visual: z.number().min(0).max(10),
    narrationAlignment: z.number().min(0).max(10),
    audio: z.number().min(0).max(10),
    caption: z.number().min(0).max(10),
    creative: z.number().min(0).max(10),
    pacing: z.number().min(0).max(10),
    retentionPotential: z.number().min(0).max(10),
    overall: z.number().min(0).max(10),
  })
  .strict();

export type QualityScores = z.infer<typeof qualityScoresSchema>;

// ---------------------------------------------------------------------------
// Gate decision and approval
// ---------------------------------------------------------------------------

export const QA_GATE_DECISIONS = ['PASS', 'REVISION_REQUIRED', 'REJECTED'] as const;

export type QaGateDecision = (typeof QA_GATE_DECISIONS)[number];

export const QA_APPROVAL_STATUSES = ['AUTO_APPROVED', 'AWAITING_APPROVAL', 'REVISION_REQUIRED', 'REJECTED'] as const;

export type QaApprovalStatus = (typeof QA_APPROVAL_STATUSES)[number];

/**
 * The gate decision is the deterministic verdict of the quality aggregator:
 * any CRITICAL issue rejects the production, HIGH issues above the configured
 * threshold force a revision, everything else passes. A critical failure must
 * stay visible even when the aggregate score is high, so the gate is derived
 * from issues, never from the overall score alone.
 */
export const qaGateDecisionSchema = z.enum(QA_GATE_DECISIONS);

// ---------------------------------------------------------------------------
// Revision
// ---------------------------------------------------------------------------

export const REVISION_TARGET_STAGES = [
  'edit-plan',
  'timeline-plan',
  'visual-plan',
  'scene-plan',
  'creative-blueprint',
  'renderer',
] as const;

export type RevisionTargetStage = (typeof REVISION_TARGET_STAGES)[number];

export const affectedRegionSchema = z
  .object({
    startMs: z.number().nonnegative(),
    endMs: z.number().nonnegative(),
    sceneId: z.string().optional(),
    regionId: z.string().optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.endMs < value.startMs) {
      ctx.addIssue({ code: 'custom', message: 'endMs must be >= startMs', path: ['endMs'] });
    }
  });

export type AffectedRegion = z.infer<typeof affectedRegionSchema>;

export const revisionDecisionSchema = z
  .object({
    required: z.boolean(),
    revisionNumber: z.number().int().nonnegative(),
    targetStages: z.array(z.enum(REVISION_TARGET_STAGES)).default([]),
    affectedRegions: z.array(affectedRegionSchema).default([]),
    reason: z.string().default(''),
    recommendedActions: z.array(z.string().min(1)).default([]),
    previousOverall: z.number().min(0).max(10).optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.required && value.targetStages.length === 0) {
      ctx.addIssue({ code: 'custom', message: 'a required revision must name at least one target stage', path: ['targetStages'] });
    }
    if (value.required && value.reason.length === 0) {
      ctx.addIssue({ code: 'custom', message: 'a required revision must carry a reason', path: ['reason'] });
    }
  });

export type RevisionDecision = z.infer<typeof revisionDecisionSchema>;

export const revisionHistoryEntrySchema = z
  .object({
    revisionNumber: z.number().int().positive(),
    reason: z.string().min(1),
    targetStages: z.array(z.enum(REVISION_TARGET_STAGES)).default([]),
    affectedRegions: z.array(affectedRegionSchema).default([]),
    previousOverall: z.number().min(0).max(10),
    newOverall: z.number().min(0).max(10),
    decidedAt: z.string().min(1),
  })
  .strict();

export type RevisionHistoryEntry = z.infer<typeof revisionHistoryEntrySchema>;

// ---------------------------------------------------------------------------
// Observability
// ---------------------------------------------------------------------------

export const qaObservabilitySchema = z
  .object({
    analysisDurationMs: z.number().nonnegative(),
    providers: z.array(z.string().min(1)).default([]),
    models: z.array(z.string().min(1)).default([]),
    framesAnalyzed: z.number().int().nonnegative(),
    audioAnalyzedMs: z.number().nonnegative(),
    issuesFound: z.number().int().nonnegative(),
    revisionCount: z.number().int().nonnegative(),
    finalDecision: z.enum(QA_GATE_DECISIONS),
  })
  .strict();

export type QaObservability = z.infer<typeof qaObservabilitySchema>;

// ---------------------------------------------------------------------------
// QA configuration
// ---------------------------------------------------------------------------

/**
 * Gate thresholds are configurable: the number of HIGH issues that forces a
 * revision, the minimum overall score for a PASS, the revision loop bound and
 * whether a human must approve before the decision is final.
 */
export const qaConfigSchema = z
  .object({
    maxHighIssues: z.number().int().nonnegative().default(0),
    minOverallScore: z.number().min(0).max(10).default(6),
    maxRevisions: z.number().int().positive().default(3),
    requireHumanApproval: z.boolean().default(false),
    sampleFrameRate: z.number().positive().default(1),
    sceneChangeThreshold: z.number().min(0).max(1).default(0.3),
    blackPixThreshold: z.number().min(0).max(1).default(0.1),
    silenceThresholdDb: z.number().negative().default(-35),
    minSilenceMs: z.number().nonnegative().default(300),
    frozenMinMs: z.number().nonnegative().default(800),
  })
  .strict();

export type QaConfig = z.infer<typeof qaConfigSchema>;

// ---------------------------------------------------------------------------
// Report
// ---------------------------------------------------------------------------

export const videoQualityReportSchema = z
  .object({
    schemaVersion: z.literal('1.0.0'),
    reportId: z.string().min(1),
    videoRef: z.string().min(1),
    renderPlanId: z.string().min(1),
    editPlanId: z.string().min(1),
    timelineId: z.string().min(1),
    analyzedAt: z.string().min(1),
    decision: z.enum(QA_GATE_DECISIONS),
    approval: z.enum(QA_APPROVAL_STATUSES),
    scores: qualityScoresSchema,
    issues: z.array(qualityIssueSchema).default([]),
    revision: revisionDecisionSchema,
    revisionHistory: z.array(revisionHistoryEntrySchema).default([]),
    observability: qaObservabilitySchema,
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.decision === 'REJECTED' && !value.issues.some((issue) => issue.severity === 'critical')) {
      ctx.addIssue({ code: 'custom', message: 'a REJECTED report must contain at least one critical issue', path: ['decision'] });
    }
    if (value.decision === 'REVISION_REQUIRED' && !value.revision.required) {
      ctx.addIssue({ code: 'custom', message: 'a REVISION_REQUIRED report must carry a required revision decision', path: ['revision'] });
    }
  });

export type VideoQualityReport = z.infer<typeof videoQualityReportSchema>;
