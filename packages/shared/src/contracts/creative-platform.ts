import { z } from 'zod';

/**
 * Phase 6 creative director contracts. Single source of truth for the
 * creative pipeline: emotion, pacing, retention, narrative tension,
 * timeline, review, and the CreativeBlueprint. The Creative Director makes
 * creative decisions only: HOW the story is told, never WHAT it says.
 */

// ---------------------------------------------------------------------------
// Emotions
// ---------------------------------------------------------------------------

export const EMOTIONS = [
  'curiosity',
  'wonder',
  'mystery',
  'surprise',
  'anticipation',
  'tension',
  'discovery',
  'escalation',
  'awe',
  'empathy',
  'hope',
  'reflection',
  'satisfaction',
  'resolution',
] as const;

export type Emotion = (typeof EMOTIONS)[number];

export const emotionPointSchema = z
  .object({
    chapterId: z.string().min(1),
    primary: z.enum(EMOTIONS),
    secondary: z.enum(EMOTIONS),
    /** Energy level 0..1. */
    energy: z.number().min(0).max(1),
    /** Intensity 0..1. */
    intensity: z.number().min(0).max(1),
    /** What the viewer expects to happen next. */
    viewerExpectation: z.string().min(1),
    /** Emotion the chapter hands to the next one. */
    transitionEmotion: z.enum(EMOTIONS),
  })
  .strict();

export type EmotionPoint = z.infer<typeof emotionPointSchema>;

// ---------------------------------------------------------------------------
// Pacing
// ---------------------------------------------------------------------------

export const PACING_MODES = ['slow', 'steady', 'brisk', 'fast'] as const;
export type PacingMode = (typeof PACING_MODES)[number];

export const pacingPointSchema = z
  .object({
    chapterId: z.string().min(1),
    mode: z.enum(PACING_MODES),
    energy: z.number().min(0).max(1),
    /** Target sentence length bucket for narration. */
    sentenceLength: z.enum(['short', 'medium', 'long']),
    /** How much happens per minute of screen time. */
    density: z.number().min(0).max(1),
  })
  .strict();

export type PacingPoint = z.infer<typeof pacingPointSchema>;

// ---------------------------------------------------------------------------
// Retention
// ---------------------------------------------------------------------------

export const RETENTION_RISK = ['low', 'medium', 'high'] as const;
export type RetentionRisk = (typeof RETENTION_RISK)[number];

export const retentionRiskPointSchema = z
  .object({
    chapterId: z.string().min(1),
    risk: z.enum(RETENTION_RISK),
    /** Predicted drop-off 0..1 at this point. */
    predictedDropOff: z.number().min(0).max(1),
    reason: z.string().min(1),
    recommendation: z.string().min(1),
  })
  .strict();

export type RetentionRiskPoint = z.infer<typeof retentionRiskPointSchema>;

// ---------------------------------------------------------------------------
// Narrative tension
// ---------------------------------------------------------------------------

export const tensionPlanSchema = z
  .object({
    /** Open questions the video plants, in order. */
    questions: z.array(z.string()).default([]),
    /** Mysteries left unresolved on purpose. */
    mysteries: z.array(z.string()).default([]),
    /** Reveals deliberately held back, with the chapter that pays them off. */
    delayedReveals: z
      .array(
        z
          .object({
            setup: z.string().min(1),
            payoffChapterId: z.string().min(1),
          })
          .strict(),
      )
      .default([]),
    /** Payoffs that resolve earlier setups. */
    payoffs: z.array(z.string()).default([]),
    /** Conflict points. */
    conflict: z.array(z.string()).default([]),
    /** How the story resolves. */
    resolution: z.string().default(''),
  })
  .strict();

export type TensionPlan = z.infer<typeof tensionPlanSchema>;

// ---------------------------------------------------------------------------
// Timeline (before scenes exist)
// ---------------------------------------------------------------------------

export const TRANSITION_STYLES = ['cut', 'crossfade', 'wipe', 'match-cut', 'jump-cut', 'slow-fade'] as const;
export type TransitionStyle = (typeof TRANSITION_STYLES)[number];

export const timelinePointSchema = z
  .object({
    chapterId: z.string().min(1),
    targetDurationSec: z.number().min(0),
    energy: z.number().min(0).max(1),
    pacing: z.enum(PACING_MODES),
    /** Expected visual density 0..1. */
    visualDensity: z.number().min(0).max(1),
    /** Music intensity 0..1. */
    musicIntensity: z.number().min(0).max(1),
    transitionStyle: z.enum(TRANSITION_STYLES),
    /** Beats of silence for emphasis. */
    silenceOpportunities: z.array(z.string()).default([]),
  })
  .strict();

export type TimelinePoint = z.infer<typeof timelinePointSchema>;

// ---------------------------------------------------------------------------
// Review
// ---------------------------------------------------------------------------

export const CREATIVE_REVIEW_METRICS = [
  'curiosity',
  'emotionalConsistency',
  'retention',
  'pacing',
  'narrativeProgression',
  'revealTiming',
  'endingSatisfaction',
] as const;

export type CreativeReviewMetric = (typeof CREATIVE_REVIEW_METRICS)[number];

export const CREATIVE_REVIEW_ISSUES = [
  'weak-hook',
  'emotion-dip',
  'pacing-drag',
  'retention-drop',
  'misdirected-reveal',
  'weak-ending',
  'inconsistent-emotion',
] as const;

export type CreativeReviewIssueType = (typeof CREATIVE_REVIEW_ISSUES)[number];

export const creativeReviewSchema = z
  .object({
    schemaVersion: z.string().regex(/^\d+\.\d+\.\d+$/),
    blueprintId: z.string().min(1),
    scores: z.object({
      curiosity: z.number().min(0).max(1),
      emotionalConsistency: z.number().min(0).max(1),
      retention: z.number().min(0).max(1),
      pacing: z.number().min(0).max(1),
      narrativeProgression: z.number().min(0).max(1),
      revealTiming: z.number().min(0).max(1),
      endingSatisfaction: z.number().min(0).max(1),
      overall: z.number().min(0).max(1),
    }),
    issues: z
      .array(
        z
          .object({
            type: z.enum(CREATIVE_REVIEW_ISSUES),
            severity: z.enum(['low', 'medium', 'high']),
            detail: z.string().min(1),
            chapterId: z.string().optional(),
          })
          .strict(),
      )
      .default([]),
    /** Chapters predicted to underperform. */
    weakChapters: z.array(z.string()).default([]),
    passed: z.boolean(),
    revision: z.number().int().nonnegative(),
  })
  .strict();

export type CreativeReview = z.infer<typeof creativeReviewSchema>;

// ---------------------------------------------------------------------------
// Creative blueprint
// ---------------------------------------------------------------------------

export const NARRATIVE_ARC_STEPS = [
  'curiosity',
  'discovery',
  'escalation',
  'reveal',
  'reflection',
  'resolution',
] as const;

export type NarrativeArcStep = (typeof NARRATIVE_ARC_STEPS)[number];

export const creativeBlueprintSchema = z
  .object({
    schemaVersion: z.string().regex(/^\d+\.\d+\.\d+$/),
    scriptId: z.string().min(1),
    openingEmotion: z.enum(EMOTIONS),
    primaryEmotion: z.enum(EMOTIONS),
    secondaryEmotion: z.enum(EMOTIONS),
    endingEmotion: z.enum(EMOTIONS),
    narrativeArc: z.array(z.enum(NARRATIVE_ARC_STEPS)).min(1),
    emotionTimeline: z.array(emotionPointSchema).min(1),
    retentionTimeline: z.array(retentionRiskPointSchema).default([]),
    chapterEnergy: z.array(pacingPointSchema).min(1),
    revealPlan: tensionPlanSchema,
    transitionPlan: z.array(
      z
        .object({
          fromChapterId: z.string().min(1),
          toChapterId: z.string().min(1),
          style: z.enum(TRANSITION_STYLES),
        })
        .strict(),
    ),
    musicDirection: z.string().min(1),
    silencePlan: z.array(z.string()).default([]),
    visualDensityTargets: z.array(
      z
        .object({
          chapterId: z.string().min(1),
          density: z.number().min(0).max(1),
        })
        .strict(),
    ),
    audienceJourney: z.array(z.string()).min(1),
    creativeConfidence: z.number().min(0).max(1),
  })
  .strict();

export type CreativeBlueprint = z.infer<typeof creativeBlueprintSchema>;
