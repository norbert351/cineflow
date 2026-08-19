import { z } from 'zod';

/**
 * Phase 7 scene planning contracts. Single source of truth for the scene
 * pipeline: camera, transitions, composition, timing, continuity,
 * storyboard, review, and the ScenePlan. The Scene Planner designs visual
 * storytelling structure only, never media, editing, or rendering.
 */

// ---------------------------------------------------------------------------
// Camera language
// ---------------------------------------------------------------------------

export const CAMERA_LANGUAGES = [
  'wide-shot',
  'extreme-wide',
  'medium-shot',
  'close-up',
  'macro',
  'drone',
  'pov',
  'tracking',
  'push-in',
  'pull-out',
  'orbit',
  'pan',
  'tilt',
  'static',
  'handheld',
  'slow-motion',
  'time-lapse',
] as const;

export type CameraLanguage = (typeof CAMERA_LANGUAGES)[number];

// ---------------------------------------------------------------------------
// Transitions
// ---------------------------------------------------------------------------

export const SCENE_TRANSITIONS = [
  'hard-cut',
  'match-cut',
  'l-cut',
  'j-cut',
  'fade',
  'cross-dissolve',
  'whip',
  'graphic-match',
  'invisible-cut',
  'hold',
  'silence',
] as const;

export type SceneTransition = (typeof SCENE_TRANSITIONS)[number];

// ---------------------------------------------------------------------------
// Composition
// ---------------------------------------------------------------------------

export const SUBJECT_PLACEMENTS = ['center', 'rule-of-thirds', 'left-third', 'right-third', 'top-third', 'bottom-third'] as const;
export const FOCUS_DIRECTIONS = ['toward-camera', 'away-from-camera', 'screen-left', 'screen-right', 'upward', 'downward'] as const;
export type SubjectPlacement = (typeof SUBJECT_PLACEMENTS)[number];
export type FocusDirection = (typeof FOCUS_DIRECTIONS)[number];

export const compositionPlanSchema = z
  .object({
    subjectPlacement: z.enum(SUBJECT_PLACEMENTS),
    negativeSpace: z.number().min(0).max(1),
    focusDirection: z.enum(FOCUS_DIRECTIONS),
    depth: z.number().min(0).max(1),
    foreground: z.string(),
    background: z.string(),
    visualHierarchy: z.string(),
  })
  .strict();

export type CompositionPlan = z.infer<typeof compositionPlanSchema>;

// ---------------------------------------------------------------------------
// Scene
// ---------------------------------------------------------------------------

export const VISUAL_TYPES = [
  // Legacy values (kept for backward compatibility).
  'stock-video',
  'stock-image',
  'ai-image',
  'map',
  'diagram',
  'motion-graphics',
  'archive',
  'satellite',
  'animation',
  // Phase 16 editorial correction: the full visual modality vocabulary.
  'stock-photo',
  'archival-image',
  'generated-image',
  'generated-video',
  'scientific-diagram',
  'infographic',
  'timeline',
  'chart',
  'motion-graphic',
  'typography',
  'reconstruction',
  'environmental-footage',
  'macro-footage',
  'comparison-visual',
  'subject-close-up',
  'wide-establishing',
] as const;

export type VisualType = (typeof VISUAL_TYPES)[number];

export const REVEAL_STAGES = ['setup', 'build', 'climax', 'payoff', 'reflection', 'resolution'] as const;
export type RevealStage = (typeof REVEAL_STAGES)[number];

export const TIME_OF_DAY = ['dawn', 'morning', 'noon', 'afternoon', 'dusk', 'night', 'unknown'] as const;
export type TimeOfDay = (typeof TIME_OF_DAY)[number];

export const sceneShotSchema = z
  .object({
    id: z.string().min(1),
    narrationRef: z.string().min(1),
    startTimeSec: z.number().min(0),
    endTimeSec: z.number().min(0),
    estimatedDurationSec: z.number().min(0),
    narrativePurpose: z.string().min(1),
    viewerObjective: z.string().min(1),
    emotion: z.string().min(1),
    energy: z.number().min(0).max(1),
    revealStage: z.enum(REVEAL_STAGES),
    visualGoal: z.string().min(1),
    primarySubject: z.string().min(1),
    secondarySubject: z.string().default(''),
    action: z.string().min(1),
    location: z.string().min(1),
    historicalPeriod: z.string().default(''),
    timeOfDay: z.enum(TIME_OF_DAY),
    requiredVisualType: z.enum(VISUAL_TYPES),
    visualComplexity: z.number().min(0).max(1),
    expectedMotion: z.string().min(1),
    cameraLanguage: z.enum(CAMERA_LANGUAGES),
    transitionStyle: z.enum(SCENE_TRANSITIONS),
    soundPriority: z.enum(['none', 'low', 'medium', 'high']),
    musicIntensity: z.number().min(0).max(1),
    silenceOpportunity: z.boolean(),
    graphicOpportunity: z.boolean(),
    expectedVisualDensity: z.number().min(0).max(1),
    sceneConfidence: z.number().min(0).max(1),
    composition: compositionPlanSchema.optional(),
  })
  .strict();

export type SceneShot = z.infer<typeof sceneShotSchema>;

// ---------------------------------------------------------------------------
// Storyboard
// ---------------------------------------------------------------------------

export const storyboardEntrySchema = z
  .object({
    sceneId: z.string().min(1),
    purpose: z.string().min(1),
    visualDescription: z.string().min(1),
    cameraDirection: z.string().min(1),
    motionIntent: z.string().min(1),
    transition: z.enum(SCENE_TRANSITIONS),
    timing: z.string().min(1),
    expectedAssets: z.array(z.string()).default([]),
    graphicPlaceholders: z.array(z.string()).default([]),
    audioNotes: z.string().min(1),
  })
  .strict();

export type StoryboardEntry = z.infer<typeof storyboardEntrySchema>;

// ---------------------------------------------------------------------------
// Continuity
// ---------------------------------------------------------------------------

export const CONTINUITY_AXES = [
  'timeline',
  'character',
  'historical',
  'geographical',
  'lighting',
  'emotional',
  'visual',
] as const;

export type ContinuityAxis = (typeof CONTINUITY_AXES)[number];

export const continuityViolationSchema = z
  .object({
    axis: z.enum(CONTINUITY_AXES),
    severity: z.enum(['low', 'medium', 'high']),
    betweenSceneIds: z.tuple([z.string(), z.string()]),
    detail: z.string().min(1),
    recommendation: z.string().min(1),
  })
  .strict();

export type ContinuityViolation = z.infer<typeof continuityViolationSchema>;

export const continuityReportSchema = z
  .object({
    violations: z.array(continuityViolationSchema).default([]),
    passed: z.boolean(),
  })
  .strict();

export type ContinuityReport = z.infer<typeof continuityReportSchema>;

// ---------------------------------------------------------------------------
// Timing
// ---------------------------------------------------------------------------

export const timingPointSchema = z
  .object({
    sceneId: z.string().min(1),
    durationSec: z.number().min(0),
    attentionCurve: z.enum(['rise', 'hold', 'peak', 'settle', 'rest']),
  })
  .strict();

export type TimingPoint = z.infer<typeof timingPointSchema>;

// ---------------------------------------------------------------------------
// Scene plan
// ---------------------------------------------------------------------------

export const scenePlanSchema = z
  .object({
    schemaVersion: z.string().regex(/^\d+\.\d+\.\d+$/),
    scriptId: z.string().min(1),
    scenes: z.array(sceneShotSchema).min(1),
    storyboard: z.array(storyboardEntrySchema).min(1),
    continuity: continuityReportSchema,
    timing: z.array(timingPointSchema).min(1),
    totalDurationSec: z.number().min(0),
    sceneConfidence: z.number().min(0).max(1),
  })
  .strict();

export type ScenePlan = z.infer<typeof scenePlanSchema>;

// ---------------------------------------------------------------------------
// Review
// ---------------------------------------------------------------------------

export const SCENE_REVIEW_METRICS = [
  'narrationAlignment',
  'visualLogic',
  'continuity',
  'pacing',
  'sceneVariety',
  'emotionalProgression',
  'transitionQuality',
  'cameraDiversity',
  'viewerEngagement',
] as const;

export type SceneReviewMetric = (typeof SCENE_REVIEW_METRICS)[number];

export const SCENE_REVIEW_ISSUES = [
  'narration-mismatch',
  'visual-logic-break',
  'continuity-violation',
  'pacing-drag',
  'monotone-camera',
  'weak-transition',
  'emotion-flat',
  'redundant-scene',
] as const;

export type SceneReviewIssueType = (typeof SCENE_REVIEW_ISSUES)[number];

export const sceneReviewIssueSchema = z
  .object({
    type: z.enum(SCENE_REVIEW_ISSUES),
    severity: z.enum(['low', 'medium', 'high']),
    detail: z.string().min(1),
    sceneId: z.string().optional(),
  })
  .strict();

export type SceneReviewIssue = z.infer<typeof sceneReviewIssueSchema>;

export const sceneReviewSchema = z
  .object({
    schemaVersion: z.string().regex(/^\d+\.\d+\.\d+$/),
    planId: z.string().min(1),
    scores: z.object({
      narrationAlignment: z.number().min(0).max(1),
      visualLogic: z.number().min(0).max(1),
      continuity: z.number().min(0).max(1),
      pacing: z.number().min(0).max(1),
      sceneVariety: z.number().min(0).max(1),
      emotionalProgression: z.number().min(0).max(1),
      transitionQuality: z.number().min(0).max(1),
      cameraDiversity: z.number().min(0).max(1),
      viewerEngagement: z.number().min(0).max(1),
      overall: z.number().min(0).max(1),
    }),
    issues: z.array(sceneReviewIssueSchema).default([]),
    affectedSceneIds: z.array(z.string()).default([]),
    passed: z.boolean(),
    revision: z.number().int().nonnegative(),
  })
  .strict();

export type SceneReview = z.infer<typeof sceneReviewSchema>;
