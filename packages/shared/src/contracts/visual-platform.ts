import { z } from 'zod';
import { mediaItemSchema } from './provider.js';
import { SCENE_TRANSITIONS, VISUAL_TYPES, type VisualType } from './scene-platform.js';

/**
 * The visual modalities CineFlow can choose between. The system picks the
 * type that best communicates the narration — never defaults blindly to
 * stock footage. "shark" alone is not sufficient relevance; a sentence
 * about electroreception wants a diagram, a sentence about geography wants
 * a map, a process wants the process shown. The canonical enum lives in
 * scene-platform (VISUAL_TYPES); re-exported here for visual-platform
 * consumers.
 */
export type { VisualType };
export { VISUAL_TYPES };

/**
 * Phase 8 visual intelligence contracts. Single source of truth for the
 * visual pipeline: visual reasoning, asset scoring, license metadata,
 * generation decisions, shot selection, the VisualPlan, and visual review.
 * The Visual Intelligence Platform decides WHAT to show, WHICH assets
 * satisfy each scene, WHEN AI generation is preferable, WHETHER stock media
 * is sufficient, and how good the visuals are. It never edits video,
 * renders timelines, generates subtitles, mixes audio, or publishes.
 */

// ---------------------------------------------------------------------------
// Visual reasoning
// ---------------------------------------------------------------------------

export const VISUAL_OBJECTIVES = [
  'establish',
  'explain',
  'reveal',
  'demonstrate',
  'compare',
  'contrast',
  'document',
  'evoke',
  'contextualize',
  'visualize',
] as const;

export type VisualObjective = (typeof VISUAL_OBJECTIVES)[number];

/** Macro coverage zooms into detail, wide coverage shows the whole scene. */
export const COVERAGE_MODES = ['macro', 'wide', 'balanced'] as const;

export type CoverageMode = (typeof COVERAGE_MODES)[number];

export const VISUAL_STYLES = [
  'cinematic',
  'documentary',
  'editorial',
  'educational',
  'atmospheric',
  'archival',
  'technical',
  'minimal',
] as const;

export type VisualStyle = (typeof VISUAL_STYLES)[number];

/**
 * Semantic signature of a visual: the dimensions along which two assets can
 * FEEL identical even when they are different files. Reuse detection must
 * compare these, not just providerItemId — a shark swimming left followed
 * by a different shark swimming left is visually repetitive.
 */
export const semanticSignatureSchema = z
  .object({
    subject: z.string().min(1),
    cameraAngle: z.string().min(1),
    composition: z.string().min(1),
    visualAction: z.string().min(1),
    environment: z.string().min(1),
    colorPattern: z.string().min(1),
    framing: z.string().min(1),
    narrativePurpose: z.string().min(1),
  })
  .strict();

export type SemanticSignature = z.infer<typeof semanticSignatureSchema>;

export const visualReasoningSchema = z
  .object({
    primaryVisualObjective: z.enum(VISUAL_OBJECTIVES),
    supportingVisuals: z.array(z.string()).default([]),
    motionIntent: z.string().min(1),
    /** 0..1, how strongly the scene demands historically authentic imagery. */
    historicalAuthenticity: z.number().min(0).max(1),
    /** 0..1, how photorealistic the scene expects its imagery to be. */
    expectedRealism: z.number().min(0).max(1),
    animationOpportunity: z.boolean(),
    diagramOpportunity: z.boolean(),
    mapOpportunity: z.boolean(),
    infographicOpportunity: z.boolean(),
    coverage: z.enum(COVERAGE_MODES),
    requiredBroll: z.array(z.string()).default([]),
    expectedEmotionalImpact: z.string().min(1),
  })
  .strict();

export type VisualReasoning = z.infer<typeof visualReasoningSchema>;

// ---------------------------------------------------------------------------
// Asset scoring
// ---------------------------------------------------------------------------

/**
 * Ten-axis score for one candidate asset. Every axis is 0..10 where 10 is
 * best. generationCost scores high when generation is cheap: stock and
 * cache hits are free, AI generation costs money and scores lower.
 *
 * Professional-editor phase: the axis set now covers the full relevance
 * contract — semanticRelevance, narrationAlignment, storyImportance,
 * visualQuality, authenticity, novelty, temporalFit, emotionalFit — so a
 * final production asset can never carry an unknown or invented score.
 */
export const assetScoreSchema = z
  .object({
    overall: z.number().min(0).max(10),
    /** How semantically on-topic the asset is for the narration beat (LLM-assessed where available). */
    semanticRelevance: z.number().min(0).max(10),
    /** How well the visual supports the specific sentence being spoken. */
    narrationAlignment: z.number().min(0).max(10),
    /** How important this visual is to the story beat (reveals and explanations score higher). */
    storyImportance: z.number().min(0).max(10),
    visualQuality: z.number().min(0).max(10),
    authenticity: z.number().min(0).max(10),
    /** How fresh the asset is within this production (penalized by prior uses). */
    novelty: z.number().min(0).max(10),
    /** How well the asset fits the beat's temporal placement (establishing vs payoff). */
    temporalFit: z.number().min(0).max(10),
    motionQuality: z.number().min(0).max(10),
    emotionalFit: z.number().min(0).max(10),
    technicalQuality: z.number().min(0).max(10),
    licenseConfidence: z.number().min(0).max(10),
    providerConfidence: z.number().min(0).max(10),
    generationCost: z.number().min(0).max(10),
    /** narrationMatch kept as the deterministic alias for narrationAlignment. */
    narrationMatch: z.number().min(0).max(10),
  })
  .strict();

export type AssetScore = z.infer<typeof assetScoreSchema>;

// ---------------------------------------------------------------------------
// Candidate assets
// ---------------------------------------------------------------------------

export const ASSET_SOURCES = ['cache', 'stock', 'ai'] as const;

export type AssetSource = (typeof ASSET_SOURCES)[number];

/** One ranked candidate for a scene, carrying its ten-axis score. */
export const candidateAssetSchema = z
  .object({
    asset: mediaItemSchema,
    query: z.string().min(1),
    source: z.enum(ASSET_SOURCES),
    score: assetScoreSchema,
    rationale: z.string().min(1),
  })
  .strict();

export type CandidateAsset = z.infer<typeof candidateAssetSchema>;

// ---------------------------------------------------------------------------
// Licensing
// ---------------------------------------------------------------------------

export const licenseMetadataSchema = z
  .object({
    license: z.enum(['free', 'standard', 'enhanced']),
    commercialUse: z.boolean(),
    attributionRequired: z.boolean(),
    /** Whether the license allows AI-generated content to be published. */
    aiGenerationAllowed: z.boolean(),
    verified: z.boolean(),
  })
  .strict();

export type LicenseMetadata = z.infer<typeof licenseMetadataSchema>;

// ---------------------------------------------------------------------------
// Generation decisions
// ---------------------------------------------------------------------------

export const GENERATION_CATEGORIES = [
  'historical-reconstruction',
  'impossible-camera',
  'microscopic',
  'ancient-civilizations',
  'conceptual-diagram',
  'scientific-visualization',
  'fantasy-visualization',
  'unavailable-footage',
  'none',
] as const;

export type GenerationCategory = (typeof GENERATION_CATEGORIES)[number];

/**
 * Documented decision about AI generation for one scene. Every scene gets a
 * decision entry, so both generation and the refusal to generate carry a
 * written justification.
 */
export const generationDecisionSchema = z
  .object({
    generate: z.boolean(),
    category: z.enum(GENERATION_CATEGORIES),
    reason: z.string().min(1),
    prompt: z.string().min(1),
    negativePrompt: z.string().default(''),
    aspectRatio: z.enum(['landscape', 'portrait', 'square']),
    estimatedCostUsd: z.number().nonnegative().default(0),
    fallbackToStock: z.boolean().default(true),
  })
  .strict();

export type GenerationDecision = z.infer<typeof generationDecisionSchema>;

// ---------------------------------------------------------------------------
// Shot selection
// ---------------------------------------------------------------------------

export const shotSelectionSchema = z
  .object({
    sceneId: z.string().min(1),
    selected: z.array(candidateAssetSchema).min(1),
    alternatives: z.array(candidateAssetSchema).default([]),
    fallbacks: z.array(candidateAssetSchema).default([]),
    /** 0..1, selected count over required asset count. */
    coverageRatio: z.number().min(0).max(1),
    sufficient: z.boolean(),
    notes: z.string().min(1),
  })
  .strict();

export type ShotSelection = z.infer<typeof shotSelectionSchema>;

// ---------------------------------------------------------------------------
// Visual memory
// ---------------------------------------------------------------------------

/** Reuse registry. Keys are provider:providerItemId, counts are uses. */
export const visualMemorySchema = z
  .object({
    assetUses: z.record(z.string(), z.number().int().nonnegative()).default({}),
    maxUsesPerAsset: z.number().int().positive().default(3),
  })
  .strict();

export type VisualMemory = z.infer<typeof visualMemorySchema>;

// ---------------------------------------------------------------------------
// Visual plan
// ---------------------------------------------------------------------------

/**
 * One scene of the VisualPlan. Combines the approved visual direction
 * (camera intent, style, motion, duration, transition, graphics) with the
 * asset decisions (selected, alternatives, scores, license metadata,
 * generation decisions, fallbacks). Downstream packages consume this and
 * nothing else.
 */
export const visualPlanSceneSchema = z
  .object({
    sceneId: z.string().min(1),
    cameraIntent: z.string().min(1),
    visualStyle: z.enum(VISUAL_STYLES),
    /** The visual modality chosen for this scene: diagram, map, macro, comparison... */
    visualType: z.enum(VISUAL_TYPES).optional(),
    /** Semantic signature: the dimensions along which reuse must be detected. */
    semanticSignature: semanticSignatureSchema.optional(),
    motionNotes: z.string().min(1),
    expectedDurationSec: z.number().positive(),
    transition: z.enum(SCENE_TRANSITIONS),
    graphicOpportunities: z.array(z.string()).default([]),
    selectedAssets: z.array(candidateAssetSchema).min(1),
    alternativeAssets: z.array(candidateAssetSchema).default([]),
    fallbackAssets: z.array(candidateAssetSchema).default([]),
    licenseMetadata: z.array(licenseMetadataSchema).min(1),
    generationDecisions: z.array(generationDecisionSchema).default([]),
    confidence: z.number().min(0).max(1),
  })
  .strict();

export type VisualPlanScene = z.infer<typeof visualPlanSceneSchema>;

export const visualPlanSchema = z
  .object({
    schemaVersion: z.string().regex(/^\d+\.\d+\.\d+$/),
    scriptId: z.string().min(1),
    scenes: z.array(visualPlanSceneSchema).min(1),
    visualMemory: visualMemorySchema,
    overallConfidence: z.number().min(0).max(1),
  })
  .strict();

export type VisualPlan = z.infer<typeof visualPlanSchema>;

// ---------------------------------------------------------------------------
// Visual review
// ---------------------------------------------------------------------------

export const VISUAL_REVIEW_METRICS = [
  'narrationAlignment',
  'creativeConsistency',
  'visualDiversity',
  'historicalAccuracy',
  'technicalQuality',
  'licensing',
  'continuity',
  'viewerEngagement',
  'coverage',
  'generationNecessity',
] as const;

export type VisualReviewMetric = (typeof VISUAL_REVIEW_METRICS)[number];

export const VISUAL_REVIEW_ISSUES = [
  'narration-mismatch',
  'duplicate-asset',
  'repeated-framing',
  'coverage-gap',
  'weak-license',
  'continuity-break',
  'generation-misuse',
  'low-quality-asset',
  'style-drift',
  'unsafe-reuse',
] as const;

export type VisualReviewIssueType = (typeof VISUAL_REVIEW_ISSUES)[number];

export const visualReviewIssueSchema = z
  .object({
    type: z.enum(VISUAL_REVIEW_ISSUES),
    severity: z.enum(['low', 'medium', 'high']),
    detail: z.string().min(1),
    sceneId: z.string().optional(),
  })
  .strict();

export type VisualReviewIssue = z.infer<typeof visualReviewIssueSchema>;

export const visualReviewSchema = z
  .object({
    schemaVersion: z.string().regex(/^\d+\.\d+\.\d+$/),
    planId: z.string().min(1),
    scores: z.object({
      narrationAlignment: z.number().min(0).max(1),
      creativeConsistency: z.number().min(0).max(1),
      visualDiversity: z.number().min(0).max(1),
      historicalAccuracy: z.number().min(0).max(1),
      technicalQuality: z.number().min(0).max(1),
      licensing: z.number().min(0).max(1),
      continuity: z.number().min(0).max(1),
      viewerEngagement: z.number().min(0).max(1),
      coverage: z.number().min(0).max(1),
      generationNecessity: z.number().min(0).max(1),
      overall: z.number().min(0).max(1),
    }),
    issues: z.array(visualReviewIssueSchema).default([]),
    /** Scenes the revision loop must touch, nothing else. */
    affectedSceneIds: z.array(z.string()).default([]),
    passed: z.boolean(),
    revision: z.number().int().nonnegative(),
  })
  .strict();

export type VisualReview = z.infer<typeof visualReviewSchema>;
