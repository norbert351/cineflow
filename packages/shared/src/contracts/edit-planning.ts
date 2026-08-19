import { z } from 'zod';
import { SCENE_TRANSITIONS } from './scene-platform.js';
import { EFFECT_KINDS } from './timeline-platform.js';
import { VISUAL_TYPES, semanticSignatureSchema } from './visual-platform.js';

/**
 * Phase 10 edit planning contracts. The Editing Director consumes the
 * approved TimelinePlan and produces the EditPlan: renderer-agnostic edit
 * decisions plus rhythm, transition, motion, attention, and audio
 * interaction maps, the quality review, and the revision history. The
 * EditPlan becomes the only source of truth for rendering decisions.
 */

/** Every supported edit decision type. */
export const EDIT_DECISION_TYPES = [
  'cut',
  'trim',
  'hold',
  'extend',
  'replace',
  'reorder',
  'transition',
  'speed-change',
  'zoom',
  'pan',
  'crop',
  'reframe',
  'motion',
  'overlay',
  'graphic',
  'caption-emphasis',
  'audio-ducking',
  'sfx-cue',
  'music-change',
  'silence',
  'freeze-frame',
  'punch-in',
  'punch-out',
] as const;

export type EditDecisionType = (typeof EDIT_DECISION_TYPES)[number];

/**
 * One edit decision. Every decision is traceable: it names the timeline
 * region, the reason, the source requirement it serves, and the expected
 * effect, so a deterministic renderer can execute it without an LLM.
 */
export const editDecisionSchema = z
  .object({
    decisionId: z.string().min(1),
    type: z.enum(EDIT_DECISION_TYPES),
    regionId: z.string().min(1),
    sceneId: z.string().optional(),
    reason: z.string().min(1),
    source: z.string().min(1),
    priority: z.number().min(0).max(1).default(0.5),
    confidence: z.number().min(0).max(1).default(0.8),
    expectedEffect: z.string().min(1),
    dependencies: z.array(z.string()).default([]),
    params: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).default({}),
  })
  .strict();

export type EditDecision = z.infer<typeof editDecisionSchema>;

/** Rhythm metrics measured over the timeline. */
export const rhythmMetricsSchema = z
  .object({
    averageShotDurationMs: z.number().nonnegative(),
    shotDurationVarianceMs: z.number().nonnegative(),
    cutFrequencyPerMin: z.number().nonnegative(),
    sceneCount: z.number().int().nonnegative(),
    sceneDensityPerMin: z.number().nonnegative(),
    narrationDensityWpm: z.number().nonnegative(),
    informationDensity: z.number().min(0).max(1),
    visualChangeFrequencyPerMin: z.number().nonnegative(),
    emotionalIntensity: z.number().min(0).max(1),
  })
  .strict();

export const RHYTHM_ISSUE_TYPES = [
  'slow-section',
  'over-edited',
  'repetitive-section',
  'long-static-sequence',
  'rapid-cuts',
  'abrupt-pacing-change',
] as const;

export const rhythmIssueSchema = z
  .object({
    type: z.enum(RHYTHM_ISSUE_TYPES),
    regionId: z.string().optional(),
    startMs: z.number().nonnegative(),
    endMs: z.number().nonnegative(),
    severity: z.enum(['low', 'medium', 'high']),
    detail: z.string().min(1),
  })
  .strict();

export const rhythmMapSchema = z
  .object({
    metrics: rhythmMetricsSchema,
    issues: z.array(rhythmIssueSchema).default([]),
  })
  .strict();

export type RhythmMetrics = z.infer<typeof rhythmMetricsSchema>;
export type RhythmIssue = z.infer<typeof rhythmIssueSchema>;
export type RhythmMap = z.infer<typeof rhythmMapSchema>;

/** Transition director decision for one scene boundary. */
export const transitionDecisionSchema = z
  .object({
    transitionId: z.string().min(1),
    regionId: z.string().min(1),
    fromSceneId: z.string().min(1),
    toSceneId: z.string().min(1),
    type: z.enum(SCENE_TRANSITIONS),
    durationMs: z.number().int().nonnegative(),
    reason: z.string().min(1),
    confidence: z.number().min(0).max(1),
    patternVariant: z.number().int().nonnegative().default(0),
  })
  .strict();

export const transitionMapSchema = z
  .object({
    entries: z.array(transitionDecisionSchema).default([]),
  })
  .strict();

export type TransitionDecision = z.infer<typeof transitionDecisionSchema>;
export type TransitionMap = z.infer<typeof transitionMapSchema>;

/** Motion director decision for one scene. */
export const motionDecisionSchema = z
  .object({
    motionId: z.string().min(1),
    regionId: z.string().min(1),
    sceneId: z.string().min(1),
    kind: z.enum(EFFECT_KINDS),
    startMs: z.number().int().nonnegative(),
    endMs: z.number().int().positive(),
    intensity: z.number().min(0).max(1).default(0.4),
    reason: z.string().min(1),
    confidence: z.number().min(0).max(1),
    params: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).default({}),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.endMs <= value.startMs) {
      ctx.addIssue({ code: 'custom', message: 'endMs must be greater than startMs', path: ['endMs'] });
    }
  });

export const motionMapSchema = z
  .object({
    entries: z.array(motionDecisionSchema).default([]),
  })
  .strict();

export type MotionDecision = z.infer<typeof motionDecisionSchema>;
export type MotionMap = z.infer<typeof motionMapSchema>;

/** Kinds of viewer attention risk the attention engine can detect. */
export const ATTENTION_RISK_KINDS = [
  'long-static-visual',
  'repeated-footage',
  'weak-visual-change',
  'low-information-density',
  'weak-transition',
  'narration-without-visual-support',
  'visual-narration-mismatch',
  'premature-reveal',
  'delayed-visual-response',
  'repeated-visual',
] as const;

export const ATTENTION_RISK_LEVELS = ['low', 'medium', 'high', 'critical'] as const;

export type AttentionRiskKind = (typeof ATTENTION_RISK_KINDS)[number];
export type AttentionRiskLevel = (typeof ATTENTION_RISK_LEVELS)[number];

export const attentionRiskSchema = z
  .object({
    riskId: z.string().min(1),
    kind: z.enum(ATTENTION_RISK_KINDS),
    level: z.enum(ATTENTION_RISK_LEVELS),
    regionId: z.string().min(1),
    sceneId: z.string().optional(),
    startMs: z.number().int().nonnegative(),
    endMs: z.number().int().nonnegative(),
    dropOffLikelihood: z.number().min(0).max(1),
    detail: z.string().min(1),
    recommendation: z.string().min(1),
  })
  .strict();

export const attentionMapSchema = z
  .object({
    risks: z.array(attentionRiskSchema).default([]),
    predictedRetention: z.number().min(0).max(1),
  })
  .strict();

export type AttentionRisk = z.infer<typeof attentionRiskSchema>;
export type AttentionMap = z.infer<typeof attentionMapSchema>;

/** Kinds of audio interaction instruction the Editing Director may emit. */
export const AUDIO_INTERACTION_KINDS = [
  'voiceover-ducking',
  'music-reduction',
  'sfx-cue',
  'silence',
  'impact-cue',
  'transition-cue',
  'ambient-layer',
] as const;

export const audioInteractionSchema = z
  .object({
    interactionId: z.string().min(1),
    kind: z.enum(AUDIO_INTERACTION_KINDS),
    regionId: z.string().min(1),
    sceneId: z.string().optional(),
    startMs: z.number().int().nonnegative(),
    endMs: z.number().int().positive(),
    reason: z.string().min(1),
    confidence: z.number().min(0).max(1).default(0.8),
    params: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).default({}),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.endMs <= value.startMs) {
      ctx.addIssue({ code: 'custom', message: 'endMs must be greater than startMs', path: ['endMs'] });
    }
  });

export const audioInteractionMapSchema = z
  .object({
    entries: z.array(audioInteractionSchema).default([]),
  })
  .strict();

export type AudioInteraction = z.infer<typeof audioInteractionSchema>;
export type AudioInteractionMap = z.infer<typeof audioInteractionMapSchema>;

/** The thirteen edit review metrics. */
export const EDIT_REVIEW_METRICS = [
  'narrationAlignment',
  'pacing',
  'rhythm',
  'visualDiversity',
  'continuity',
  'emotionalAlignment',
  'transitionQuality',
  'motionQuality',
  'attentionRisk',
  'effectDiscipline',
  'audioInteraction',
  'blueprintCompliance',
  'timelineIntegrity',
] as const;

export type EditReviewMetric = (typeof EDIT_REVIEW_METRICS)[number];

export const EDIT_ISSUE_SEVERITIES = ['low', 'medium', 'high', 'critical'] as const;

export const editIssueSchema = z
  .object({
    id: z.string().min(1),
    severity: z.enum(EDIT_ISSUE_SEVERITIES),
    metric: z.enum(EDIT_REVIEW_METRICS),
    regionId: z.string().optional(),
    detail: z.string().min(1),
    cause: z.string().optional(),
    decisionId: z.string().optional(),
  })
  .strict();

export type EditIssue = z.infer<typeof editIssueSchema>;

export const editReviewSchema = z
  .object({
    schemaVersion: z.string().regex(/^\d+\.\d+\.\d+$/),
    editVersion: z.number().int().nonnegative(),
    scores: z
      .object({
        narrationAlignment: z.number().min(0).max(1),
        pacing: z.number().min(0).max(1),
        rhythm: z.number().min(0).max(1),
        visualDiversity: z.number().min(0).max(1),
        continuity: z.number().min(0).max(1),
        emotionalAlignment: z.number().min(0).max(1),
        transitionQuality: z.number().min(0).max(1),
        motionQuality: z.number().min(0).max(1),
        attentionRisk: z.number().min(0).max(1),
        effectDiscipline: z.number().min(0).max(1),
        audioInteraction: z.number().min(0).max(1),
        blueprintCompliance: z.number().min(0).max(1),
        timelineIntegrity: z.number().min(0).max(1),
      })
      .strict(),
    overall: z.number().min(0).max(1),
    issues: z.array(editIssueSchema).default([]),
    passed: z.boolean(),
    revision: z.number().int().nonnegative(),
  })
  .strict();

export type EditReview = z.infer<typeof editReviewSchema>;

/** One targeted revision: issue, cause, region, new decision, expected improvement. */
export const revisionEntrySchema = z
  .object({
    revisionId: z.string().min(1),
    issueId: z.string().min(1),
    cause: z.string().min(1),
    affectedRegionId: z.string().min(1),
    oldDecisionId: z.string().optional(),
    newDecision: editDecisionSchema,
    reason: z.string().min(1),
    expectedImprovement: z.string().min(1),
    appliedAt: z.number().int().nonnegative(),
  })
  .strict();

export const revisionHistorySchema = z
  .object({
    entries: z.array(revisionEntrySchema).default([]),
  })
  .strict();

export const EDIT_APPROVAL_STATUSES = ['pending', 'approved', 'rejected'] as const;

// ---------------------------------------------------------------------------
// Editorial beat layer (professional editor): every narration beat carries a
// complete shot design so no scene exists merely to fill the screen. Each beat
// names the narration it serves, the story/emotional/visual purpose, the exact
// asset with its crop and motion, the transition with its reason, the music
// state, the SFX with timestamps, the ambience, caption behavior, emphasis
// moments, silence behavior, visual intensity, retention importance,
// confidence, and the source trace back to the upstream plan.
// ---------------------------------------------------------------------------

/** The professional shot vocabulary the editor draws from. */
export const SHOT_TYPES = [
  'extreme-wide',
  'wide',
  'medium',
  'close-up',
  'extreme-close-up',
  'macro',
  'overhead',
  'low-angle',
  'high-angle',
  'pov',
  'tracking',
  'establishing',
  'detail-insert',
  'reaction',
  'environmental',
  'object-focused',
  'subject-focused',
  'diagram',
  'map',
  'infographic',
  'text-emphasis',
  'generated-reconstruction',
] as const;

export type ShotType = (typeof SHOT_TYPES)[number];

/** Music state for one beat: how the score behaves under the narration. */
export const MUSIC_STATES = ['none', 'bed', 'riser', 'drop', 'resolve', 'suspense'] as const;

export type MusicState = (typeof MUSIC_STATES)[number];

/** SFX kinds the editor may schedule on a beat. */
export const BEAT_SFX_KINDS = [
  'impact',
  'whoosh',
  'riser',
  'hit',
  'water',
  'wind',
  'crowd',
  'machinery',
  'footsteps',
  'nature',
  'tension',
  'transition-cue',
] as const;

export type BeatSfxKind = (typeof BEAT_SFX_KINDS)[number];

/** One scheduled sound effect on a beat: timestamped, purpose-driven, volume-controlled. */
export const beatSfxSchema = z
  .object({
    sfxId: z.string().min(1),
    kind: z.enum(BEAT_SFX_KINDS),
    atMs: z.number().int().nonnegative(),
    durationMs: z.number().int().positive(),
    purpose: z.string().min(1),
    gain: z.number().min(0).max(1).default(0.5),
    source: z.string().min(1),
  })
  .strict();

export type BeatSfx = z.infer<typeof beatSfxSchema>;

/**
 * One editorial beat: the atomic unit of the EditPlan. Every field answers a
 * deliberate editorial question; nothing is decorative. The narration segment
 * is the anchor, and every visual/audio decision traces back to it.
 */
export const editorialBeatSchema = z
  .object({
    beatId: z.string().min(1),
    sceneId: z.string().min(1),
    regionId: z.string().min(1),
    // Narration anchor.
    narrationRef: z.string().min(1),
    narrationStartMs: z.number().int().nonnegative(),
    narrationEndMs: z.number().int().positive(),
    // Why this beat exists.
    storyPurpose: z.string().min(1),
    emotionalPurpose: z.string().min(1),
    visualPurpose: z.string().min(1),
    // The shot itself.
    primaryVisual: z.string().min(1),
    secondaryVisual: z.string().optional(),
    shotType: z.enum(SHOT_TYPES),
    /** Visual modality: diagram, map, macro, comparison, generated image... */
    visualType: z.enum(VISUAL_TYPES).optional(),
    /** Story arc stage this beat occupies (HOOK, EXPLANATION, REVEAL, PAYOFF...). */
    arcStage: z.string().optional(),
    /** Semantic signature for reuse detection: two beats with the same
     *  signature look identical even if the asset files differ. */
    semanticSignature: semanticSignatureSchema.optional(),
    /** Narration delivery direction: emphasis, pauses, delivery mode. */
    narrationDirection: z
      .object({
        emphasis: z.array(z.string()).default([]),
        pauseBeforeMs: z.number().int().nonnegative().default(0),
        pauseAfterMs: z.number().int().nonnegative().default(0),
        delivery: z.string().default('measured documentary narration'),
        sentenceRhythm: z.string().default('neutral'),
      })
      .optional(),
    assetRef: z.string().min(1),
    assetStartMs: z.number().int().nonnegative(),
    assetEndMs: z.number().int().positive(),
    cropScale: z
      .object({
        scale: z.number().positive().optional(),
        crop: z.string().optional(),
      })
      .optional(),
    cameraMotion: z.string().min(1),
    // How we get out of this beat.
    transition: z.enum(SCENE_TRANSITIONS),
    transitionDurationMs: z.number().int().nonnegative().default(0),
    transitionReason: z.string().min(1),
    // Sound design.
    musicState: z.enum(MUSIC_STATES),
    musicIntensity: z.number().min(0).max(1).default(0.4),
    sfx: z.array(beatSfxSchema).default([]),
    ambience: z.string().default(''),
    // Caption and emphasis behavior.
    captionBehavior: z.string().default('default'),
    emphasisMomentsMs: z.array(z.number().int().nonnegative()).default([]),
    silenceBehavior: z.string().default('none'),
    // Retention and quality accounting.
    visualIntensity: z.number().min(0).max(1),
    retentionImportance: z.number().min(0).max(1),
    confidence: z.number().min(0).max(1),
    sourceTrace: z.string().min(1),
    /** Present when this beat reuses an asset already used elsewhere. */
    reuseReason: z.string().optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.assetEndMs <= value.assetStartMs) {
      ctx.addIssue({ code: 'custom', message: 'assetEndMs must be greater than assetStartMs', path: ['assetEndMs'] });
    }
    if (value.narrationEndMs <= value.narrationStartMs) {
      ctx.addIssue({ code: 'custom', message: 'narrationEndMs must be greater than narrationStartMs', path: ['narrationEndMs'] });
    }
  });

export type EditorialBeat = z.infer<typeof editorialBeatSchema>;

/**
 * Boredom detector metrics: the measurable signals that separate a directed
 * edit from an automated slideshow. Computed deterministically from the beats
 * and maps before rendering and re-measured against the artifact in QA.
 */
export const boredomMetricsSchema = z
  .object({
    visualVariety: z.number().min(0).max(1),
    assetNovelty: z.number().min(0).max(1),
    shotVariety: z.number().min(0).max(1),
    shotDurationVariance: z.number().min(0).max(1),
    motionVariety: z.number().min(0).max(1),
    audioVariety: z.number().min(0).max(1),
    transitionVariety: z.number().min(0).max(1),
    chapterProgression: z.number().min(0).max(1),
    openingStrength: z.number().min(0).max(1),
    repetitionRate: z.number().min(0).max(1),
  })
  .strict();

export type BoredomMetrics = z.infer<typeof boredomMetricsSchema>;

/** Result of the explicit opening alignment check run before rendering. */
export const openingAlignmentSchema = z
  .object({
    checked: z.boolean(),
    passed: z.boolean(),
    firstVisualChangeMs: z.number().int().nonnegative().optional(),
    hookNarrationStartMs: z.number().int().nonnegative().optional(),
    hookNarrationText: z.string().optional(),
    firstBeatVisualPurpose: z.string().optional(),
    detail: z.string().min(1),
    issues: z.array(z.string()).default([]),
  })
  .strict();

export type OpeningAlignment = z.infer<typeof openingAlignmentSchema>;

/**
 * The Editing Director's editorial checklist: the structured answers to the
 * ten human-like editorial questions. Each answer names the beats or regions
 * it relies on, so QA can audit that the decision was actually made rather
 * than assumed. A video must not pass the quality gate when these answers
 * expose real editorial weakness — regardless of technical validity.
 */
export const editorialChecklistSchema = z
  .object({
    checked: z.boolean().default(true),
    /** Q1: does the visual communicate the exact narration? */
    visualCommunicatesNarration: z.boolean().optional(),
    /** Q2: does this visual add new information? */
    visualAddsInformation: z.boolean().optional(),
    /** Q3: is this visual already represented too many times? */
    overRepresented: z.boolean().optional(),
    /** Q4: would a different modality communicate better? */
    betterModalityAvailable: z.boolean().optional(),
    /** Q5: does the cut happen because the story changed? */
    storyDrivenCuts: z.boolean().optional(),
    /** Q6: does the music match the emotional state? */
    musicMatchesEmotion: z.boolean().optional(),
    /** Q7: does the SFX have a reason? */
    sfxHasReason: z.boolean().optional(),
    /** Q8: is the viewer seeing enough visual variety? */
    enoughVisualVariety: z.boolean().optional(),
    /** Q9: is the opening immediately compelling? */
    openingCompelling: z.boolean().optional(),
    /** Q10: does the ending feel earned? */
    endingEarned: z.boolean().optional(),
    issues: z.array(z.string()).default([]),
  })
  .strict();

export type EditorialChecklist = z.infer<typeof editorialChecklistSchema>;

/** The final EditPlan: the only source of truth for rendering decisions. */
export const editPlanSchema = z
  .object({
    schemaVersion: z.string().regex(/^\d+\.\d+\.\d+$/),
    editPlanId: z.string().min(1),
    timelineId: z.string().min(1),
    scriptId: z.string().min(1),
    editVersion: z.number().int().nonnegative(),
    sourceRefs: z
      .object({
        scenePlan: z.string().optional(),
        visualPlan: z.string().optional(),
        timelinePlan: z.string().min(1),
      })
      .strict(),
    decisions: z.array(editDecisionSchema).default([]),
    rhythmMap: rhythmMapSchema,
    transitionMap: transitionMapSchema,
    motionMap: motionMapSchema,
    attentionMap: attentionMapSchema,
    audioInteractionMap: audioInteractionMapSchema,
    /** The per-beat editorial layer: every narration beat gets a full shot design. */
    beats: z.array(editorialBeatSchema).default([]),
    /** Deterministic boredom measurements over the beats and maps. */
    boredomMetrics: boredomMetricsSchema,
    /** Explicit opening alignment check performed before rendering. */
    openingAlignment: openingAlignmentSchema,
    /** The ten human-like editorial questions, answered with structure. */
    editorialChecklist: editorialChecklistSchema.optional(),
    revisionHistory: revisionHistorySchema,
    qualityScore: z.number().min(0).max(1),
    confidence: z.number().min(0).max(1),
    approvalStatus: z.enum(EDIT_APPROVAL_STATUSES),
    review: editReviewSchema,
  })
  .strict();

export type EditPlan = z.infer<typeof editPlanSchema>;
