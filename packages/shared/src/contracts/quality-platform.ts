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
  'editorial',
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
    /** Why the problem exists (deterministic diagnosis where possible). */
    rootCause: z.string().optional(),
    /** What the targeted revision should change in measurable terms. */
    expectedImprovement: z.string().optional(),
    /** Scene ids affected by this issue, when resolvable from the plan. */
    affectedSceneIds: z.array(z.string().min(1)).optional(),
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
  'editorial',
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
    /** Editorial quality: semantic alignment, visual repetition, opening, voice-profile compliance. */
    editorial: z.number().min(0).max(10).default(10),
    overall: z.number().min(0).max(10),
  })
  .strict();

export type QualityScores = z.infer<typeof qualityScoresSchema>;

// ---------------------------------------------------------------------------
// Gate decision and approval
// ---------------------------------------------------------------------------

/**
 * Two-dimensional gate model (production validation fix):
 * - TECHNICAL_VALIDITY answers "does the MP4 work" (no critical/high issues,
 *   technical gate passes).
 * - VIEWER_QUALITY answers "is this actually a good video" (every quality
 *   gate passes and the aggregate meets the minimum).
 * PASS requires BOTH. A technically valid but creatively failing production
 * is TECHNICALLY_VALID, never PASS, never VIDEO_READY.
 */
export const QA_GATE_DECISIONS = ['PASS', 'TECHNICALLY_VALID', 'REVISION_REQUIRED', 'REJECTED'] as const;

export type QaGateDecision = (typeof QA_GATE_DECISIONS)[number];

export const QA_GATE_NAMES = [
  'TECHNICAL',
  'CONTENT',
  'NARRATION',
  'VISUAL',
  'AUDIO',
  'CREATIVE',
  'RETENTION',
  'EDITORIAL',
  'FINAL',
] as const;

export type QaGateName = (typeof QA_GATE_NAMES)[number];

export const QA_APPROVAL_STATUSES = ['AUTO_APPROVED', 'AWAITING_APPROVAL', 'REVISION_REQUIRED', 'REJECTED'] as const;

export type QaApprovalStatus = (typeof QA_APPROVAL_STATUSES)[number];

/** One gate result: its score, its configured minimum and whether it passed. */
export const qaGateResultSchema = z
  .object({
    gate: z.enum(QA_GATE_NAMES),
    score: z.number().min(0).max(10),
    threshold: z.number().min(0).max(10),
    passed: z.boolean(),
    blockingIssueIds: z.array(z.string().min(1)).default([]),
  })
  .strict();

export type QaGateResult = z.infer<typeof qaGateResultSchema>;

/** Editorial vs technical scene-change accounting (never conflated). */
export const sceneChangeStatsSchema = z
  .object({
    /** Scene count from the approved timeline plan (source of truth). */
    plannedScenes: z.number().int().nonnegative(),
    /** Planned boundaries that are visible in the render as visual changes. */
    editorialBoundaries: z.number().int().nonnegative(),
    /** Raw FFmpeg scdet events NOT explained by a planned boundary (fades, motion, compression). */
    technicalFrameChanges: z.number().int().nonnegative(),
    /** Planned boundaries that could NOT be confirmed in the render. */
    missingBoundaries: z.number().int().nonnegative(),
    /** Chapter/story-beat boundaries from the plan that are visible in the render. */
    storyBeatChanges: z.number().int().nonnegative().default(0),
    /** Planned story-beat boundaries that could NOT be confirmed in the render. */
    missingStoryBeatBoundaries: z.number().int().nonnegative().default(0),
  })
  .strict();

export type SceneChangeStats = z.infer<typeof sceneChangeStatsSchema>;

/** Repeated asset usage with intentional-vs-lazy classification. */
export const repeatedAssetSchema = z
  .object({
    hash: z.string().min(1),
    occurrences: z.number().int().positive(),
    timeMs: z.number().nonnegative(),
    durationMs: z.number().nonnegative(),
    scenes: z.array(z.string().min(1)).default([]),
    classification: z.enum(['intentional', 'lazy']),
    recommendation: z.string().min(1),
  })
  .strict();

export type RepeatedAsset = z.infer<typeof repeatedAssetSchema>;

/** Per-beat narration-to-visual alignment evidence. */
export const alignmentEntrySchema = z
  .object({
    sentenceId: z.string().min(1),
    text: z.string().min(1),
    startMs: z.number().nonnegative(),
    endMs: z.number().nonnegative(),
    sceneId: z.string().min(1),
    assetRefs: z.array(z.string().min(1)).default([]),
    /** image | video | diagram | graphics | unknown */
    visualType: z.string().default('unknown'),
    /** From the approved VisualPlan when provided; null when not measured (never invented). */
    relevanceScore: z.number().min(0).max(1).nullable().default(null),
  })
  .strict();

export type AlignmentEntry = z.infer<typeof alignmentEntrySchema>;

/**
 * The gate decision is the deterministic verdict of the quality aggregator.
 * Any CRITICAL issue rejects, HIGH issues above the threshold force a
 * revision, and every quality gate must pass before a production can be
 * considered PASS (approvable). A production with zero visual/audio/creative/
 * retention quality can never pass, regardless of how clean the render is.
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
    // Per-gate minimums: every gate must pass before a production is PASS.
    gateTechnicalMin: z.number().min(0).max(10).default(6),
    gateContentMin: z.number().min(0).max(10).default(5),
    gateNarrationMin: z.number().min(0).max(10).default(5),
    gateVisualMin: z.number().min(0).max(10).default(5),
    gateAudioMin: z.number().min(0).max(10).default(5),
    gateCreativeMin: z.number().min(0).max(10).default(5),
    gateRetentionMin: z.number().min(0).max(10).default(5),
    gateEditorialMin: z.number().min(0).max(10).default(5),
    // Categories where a zero score blocks approval unconditionally when the
    // production requires them (a video always does).
    zeroScoreBlockCategories: z
      .array(z.enum(['visual', 'audio', 'creative', 'retention']))
      .default(['visual', 'audio', 'creative', 'retention']),
    // Scene change classification tolerance.
    boundaryToleranceSec: z.number().positive().default(0.45),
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
    /** "Does the MP4 work": no criticals, no excess highs, technical gate passes. */
    technicalValidity: z.enum(['PASS', 'FAIL']),
    /** "Is this actually a good video": every quality gate passes. */
    viewerQuality: z.enum(['PASS', 'FAIL']),
    gates: z.array(qaGateResultSchema).default([]),
    scores: qualityScoresSchema,
    issues: z.array(qualityIssueSchema).default([]),
    revision: revisionDecisionSchema,
    revisionHistory: z.array(revisionHistoryEntrySchema).default([]),
    sceneChangeStats: sceneChangeStatsSchema.default({
      plannedScenes: 0, editorialBoundaries: 0, technicalFrameChanges: 0, missingBoundaries: 0, storyBeatChanges: 0, missingStoryBeatBoundaries: 0,
    }),
    reuse: z.object({ repeatedAssets: z.array(repeatedAssetSchema).default([]) }).default({ repeatedAssets: [] }),
    alignment: z.array(alignmentEntrySchema).default([]),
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
    if (value.decision === 'TECHNICALLY_VALID' && (value.technicalValidity !== 'PASS' || value.viewerQuality !== 'FAIL')) {
      ctx.addIssue({ code: 'custom', message: 'a TECHNICALLY_VALID report must have technicalValidity PASS and viewerQuality FAIL', path: ['decision'] });
    }
    if (value.decision === 'PASS' && (value.technicalValidity !== 'PASS' || value.viewerQuality !== 'PASS')) {
      ctx.addIssue({ code: 'custom', message: 'a PASS report must have both technicalValidity PASS and viewerQuality PASS', path: ['decision'] });
    }
  });

export type VideoQualityReport = z.infer<typeof videoQualityReportSchema>;
