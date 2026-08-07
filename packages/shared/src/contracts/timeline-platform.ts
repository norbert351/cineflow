import { z } from 'zod';
import { channelConfigSchema } from './channel-config.js';
import { SCENE_TRANSITIONS } from './scene-platform.js';

/**
 * Phase 9 timeline platform contracts. Single source of truth for the
 * frame-accurate TimelinePlan: tracks, layer definitions, timeline regions,
 * cue points, caption plan, graphics plan, transition schedule, effects
 * schedule, synchronization map, validation report, and confidence.
 * The Timeline Builder assembles the production timeline before any creative
 * editing; it never trims, grades, mixes, renders, or publishes.
 */

// ---------------------------------------------------------------------------
// Frame accuracy
// ---------------------------------------------------------------------------

export const TIMECODE_MODES = ['drop-frame', 'non-drop-frame'] as const;

export type TimecodeMode = (typeof TIMECODE_MODES)[number];

/** Common broadcast/web frame rates. Fractional values are 29.97 etc. */
export const FPS_PRESETS = [23.976, 24, 25, 29.97, 30, 50, 59.94, 60] as const;

export const ASPECT_RATIOS = ['16:9', '9:16', '1:1', '4:3', '3:4', '21:9'] as const;

export type AspectRatio = (typeof ASPECT_RATIOS)[number];

export const resolutionSchema = z
  .object({
    width: z.number().int().positive(),
    height: z.number().int().positive(),
  })
  .strict();

export type Resolution = z.infer<typeof resolutionSchema>;

/**
 * Frame accuracy profile. Both frame timing and millisecond timing are
 * supported: `timebase` selects the canonical unit and every duration in the
 * plan is expressed in milliseconds while frame-accurate helpers convert to
 * and from whole frames. `vfrAware` marks plans built against variable frame
 * rate sources so downstream tools do not assume a constant cadence.
 */
export const frameAccuracySchema = z
  .object({
    fps: z.number().positive(),
    timecodeMode: z.enum(TIMECODE_MODES),
    vfrAware: z.boolean(),
    timebase: z.enum(['frames', 'milliseconds']).default('milliseconds'),
  })
  .strict();

export type FrameAccuracy = z.infer<typeof frameAccuracySchema>;

// ---------------------------------------------------------------------------
// Timeline metadata
// ---------------------------------------------------------------------------

export const timelineMetadataSchema = z
  .object({
    fps: z.number().positive(),
    timecodeMode: z.enum(TIMECODE_MODES),
    vfrAware: z.boolean(),
    timebase: z.enum(['frames', 'milliseconds']).default('milliseconds'),
    resolution: resolutionSchema,
    aspectRatio: z.enum(ASPECT_RATIOS),
    durationMs: z.number().int().nonnegative(),
  })
  .strict();

export type TimelineMetadata = z.infer<typeof timelineMetadataSchema>;

// ---------------------------------------------------------------------------
// Tracks
// ---------------------------------------------------------------------------

export const TRACK_KINDS = [
  'video',
  'audio',
  'voiceover',
  'music',
  'sfx',
  'caption',
  'graphics',
  'overlay',
  'mask',
  'camera-motion',
  'metadata',
] as const;

export type TrackKind = (typeof TRACK_KINDS)[number];

/** Unbounded track model: any number of tracks of any kind. */
export const trackSchema = z
  .object({
    id: z.string().min(1),
    kind: z.enum(TRACK_KINDS),
    name: z.string().min(1),
    index: z.number().int().nonnegative(),
    visible: z.boolean().default(true),
    locked: z.boolean().default(false),
    muted: z.boolean().default(false),
  })
  .strict();

export type Track = z.infer<typeof trackSchema>;

// ---------------------------------------------------------------------------
// Layer definitions
// ---------------------------------------------------------------------------

export const BLEND_MODES = [
  'normal',
  'multiply',
  'screen',
  'overlay',
  'darken',
  'lighten',
  'add',
  'soft-light',
  'hard-light',
] as const;

export type BlendMode = (typeof BLEND_MODES)[number];

/**
 * A reusable layer definition. Layers carry start, end, priority (lower wins,
 * drawn first), visibility, opacity, blend mode, the track they live on, and
 * the layer ids they depend on.
 */
export const layerDefinitionSchema = z
  .object({
    id: z.string().min(1),
    name: z.string().min(1),
    kind: z.enum(TRACK_KINDS),
    trackId: z.string().min(1),
    startMs: z.number().int().nonnegative(),
    endMs: z.number().int().positive(),
    priority: z.number().int().nonnegative(),
    visible: z.boolean().default(true),
    opacity: z.number().min(0).max(1).default(1),
    blendMode: z.enum(BLEND_MODES).default('normal'),
    dependencies: z.array(z.string()).default([]),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.endMs <= value.startMs) {
      ctx.addIssue({ code: 'custom', message: 'endMs must be greater than startMs', path: ['endMs'] });
    }
  });

export type LayerDefinition = z.infer<typeof layerDefinitionSchema>;

// ---------------------------------------------------------------------------
// Timeline regions
// ---------------------------------------------------------------------------

export const REGION_KINDS = ['scene', 'pre-roll', 'post-roll', 'hold', 'freeze', 'gap', 'silence', 'transition'] as const;

export type RegionKind = (typeof REGION_KINDS)[number];

/**
 * A contiguous region of the timeline. Scene regions carry the asset refs
 * selected for that scene so missing-asset detection needs no external plan.
 */
export const timelineRegionSchema = z
  .object({
    id: z.string().min(1),
    kind: z.enum(REGION_KINDS),
    startMs: z.number().int().nonnegative(),
    endMs: z.number().int().positive(),
    sceneId: z.string().optional(),
    anchorId: z.string().optional(),
    assetRefs: z.array(z.string()).default([]),
    label: z.string().default(''),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.endMs <= value.startMs) {
      ctx.addIssue({ code: 'custom', message: 'endMs must be greater than startMs', path: ['endMs'] });
    }
  });

export type TimelineRegion = z.infer<typeof timelineRegionSchema>;

// ---------------------------------------------------------------------------
// Cue points
// ---------------------------------------------------------------------------

export const CUE_KINDS = [
  'map',
  'chart',
  'lower-third',
  'callout',
  'label',
  'diagram',
  'infographic',
  'progress-indicator',
  'timeline-marker',
] as const;

export type CueKind = (typeof CUE_KINDS)[number];

/** A scheduled cue point. Cues announce intent; the graphics plan carries config. */
export const cuePointSchema = z
  .object({
    id: z.string().min(1),
    kind: z.enum(CUE_KINDS),
    sceneId: z.string().min(1),
    atMs: z.number().int().nonnegative(),
    durationMs: z.number().int().nonnegative().default(0),
    priority: z.number().int().nonnegative().default(0),
    label: z.string().default(''),
  })
  .strict();

export type CuePoint = z.infer<typeof cuePointSchema>;

// ---------------------------------------------------------------------------
// Transition schedule
// ---------------------------------------------------------------------------

export const transitionScheduleEntrySchema = z
  .object({
    id: z.string().min(1),
    fromSceneId: z.string().min(1),
    toSceneId: z.string().min(1),
    type: z.enum(SCENE_TRANSITIONS),
    durationMs: z.number().int().nonnegative().default(0),
    /** The frame at which the transition lands (start of the incoming scene). */
    boundaryMs: z.number().int().nonnegative(),
    /** Overlap between outgoing and incoming clips during the transition. */
    overlapMs: z.number().int().nonnegative().default(0),
  })
  .strict();

export type TransitionScheduleEntry = z.infer<typeof transitionScheduleEntrySchema>;

// ---------------------------------------------------------------------------
// Effects schedule
// ---------------------------------------------------------------------------

export const EFFECT_KINDS = [
  'zoom',
  'pan',
  'blur',
  'glow',
  'vignette',
  'camera-shake',
  'speed-ramp',
  'ken-burns',
  'parallax',
  'mask',
  'motion-blur',
] as const;

export type EffectKind = (typeof EFFECT_KINDS)[number];

export const effectKeyframeSchema = z
  .object({
    /** 0..1 progress across the effect range. */
    t: z.number().min(0).max(1),
    value: z.number(),
  })
  .strict();

export type EffectKeyframe = z.infer<typeof effectKeyframeSchema>;

/** Scheduled effect. Schedules only — the effects plan never executes them. */
export const effectScheduleEntrySchema = z
  .object({
    id: z.string().min(1),
    kind: z.enum(EFFECT_KINDS),
    sceneId: z.string().min(1),
    assetRef: z.string().optional(),
    startMs: z.number().int().nonnegative(),
    endMs: z.number().int().positive(),
    params: z.record(z.string(), z.union([z.number(), z.string(), z.boolean()])).default({}),
    keyframes: z.array(effectKeyframeSchema).default([]),
    priority: z.number().int().nonnegative().default(0),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.endMs <= value.startMs) {
      ctx.addIssue({ code: 'custom', message: 'endMs must be greater than startMs', path: ['endMs'] });
    }
  });

export type EffectScheduleEntry = z.infer<typeof effectScheduleEntrySchema>;

// ---------------------------------------------------------------------------
// Caption plan
// ---------------------------------------------------------------------------

export const captionEntrySchema = z
  .object({
    id: z.string().min(1),
    sentenceId: z.string().min(1),
    sceneId: z.string().min(1),
    /** Grouping id: consecutive sentences merged into one caption group. */
    groupId: z.string().min(1),
    startMs: z.number().int().nonnegative(),
    endMs: z.number().int().positive(),
    text: z.string().min(1),
    lines: z.array(z.string()).min(1),
    highlightWords: z.array(z.string()).default([]),
    animationHint: z.string().default('fade'),
    safeZone: z.string().default('bottom-center'),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.endMs <= value.startMs) {
      ctx.addIssue({ code: 'custom', message: 'endMs must be greater than startMs', path: ['endMs'] });
    }
  });

export type CaptionEntry = z.infer<typeof captionEntrySchema>;

/** Caption instructions only — captions are never rendered here. */
export const captionPlanSchema = z
  .object({
    enabled: z.boolean().default(true),
    style: z.string().min(1).default('bottom-center'),
    maxCharsPerLine: z.number().int().positive().default(42),
    entries: z.array(captionEntrySchema).default([]),
  })
  .strict();

export type CaptionPlan = z.infer<typeof captionPlanSchema>;

// ---------------------------------------------------------------------------
// Graphics plan
// ---------------------------------------------------------------------------

export const GRAPHIC_PLAN_KINDS = [
  'title',
  'lower-third',
  'caption',
  'chart',
  'map-overlay',
  'end-screen',
  'callout',
  'label',
  'diagram',
  'infographic',
  'progress',
  'timeline-marker',
] as const;

export type GraphicPlanKind = (typeof GRAPHIC_PLAN_KINDS)[number];

export const graphicsPlanEntrySchema = z
  .object({
    id: z.string().min(1),
    kind: z.enum(GRAPHIC_PLAN_KINDS),
    sceneId: z.string().min(1),
    cueRef: z.string().optional(),
    startMs: z.number().int().nonnegative(),
    endMs: z.number().int().positive(),
    config: z
      .object({
        text: z.string().min(1),
        font: z.string().min(1),
        color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
        position: z.enum(['center', 'bottom-left', 'bottom-right', 'top-left', 'top-right', 'bottom-center']),
        animation: z.string().min(1).default('fade'),
      })
      .strict(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.endMs <= value.startMs) {
      ctx.addIssue({ code: 'custom', message: 'endMs must be greater than startMs', path: ['endMs'] });
    }
  });

export type GraphicsPlanEntry = z.infer<typeof graphicsPlanEntrySchema>;

export const graphicsPlanSchema = z
  .object({
    entries: z.array(graphicsPlanEntrySchema).default([]),
  })
  .strict();

export type GraphicsPlan = z.infer<typeof graphicsPlanSchema>;

// ---------------------------------------------------------------------------
// Synchronization map
// ---------------------------------------------------------------------------

/** One narration sentence pinned to an exact timeline range. */
export const narrationSyncEntrySchema = z
  .object({
    sentenceId: z.string().min(1),
    chapterId: z.string().min(1),
    sceneId: z.string().min(1),
    text: z.string().min(1),
    startMs: z.number().int().nonnegative(),
    endMs: z.number().int().positive(),
    /** Effective reading rate used to place the sentence, words per minute. */
    wpm: z.number().positive().default(150),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.endMs <= value.startMs) {
      ctx.addIssue({ code: 'custom', message: 'endMs must be greater than startMs', path: ['endMs'] });
    }
  });

export type NarrationSyncEntry = z.infer<typeof narrationSyncEntrySchema>;

export const SYNC_KINDS = ['music', 'sfx', 'silence', 'transition', 'graphic'] as const;

export type SyncKind = (typeof SYNC_KINDS)[number];

export const syncEntrySchema = z
  .object({
    id: z.string().min(1),
    kind: z.enum(SYNC_KINDS),
    sceneId: z.string().optional(),
    startMs: z.number().int().nonnegative(),
    endMs: z.number().int().positive(),
    ref: z.string().optional(),
    label: z.string().default(''),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.endMs <= value.startMs) {
      ctx.addIssue({ code: 'custom', message: 'endMs must be greater than startMs', path: ['endMs'] });
    }
  });

export type SyncEntry = z.infer<typeof syncEntrySchema>;

/**
 * Every narration sentence maps to an exact timeline range; music, sfx,
 * silence, and transitions are synchronized to the same frame-accurate grid.
 */
export const synchronizationMapSchema = z
  .object({
    narration: z.array(narrationSyncEntrySchema).default([]),
    music: z.array(syncEntrySchema).default([]),
    sfx: z.array(syncEntrySchema).default([]),
    silence: z.array(syncEntrySchema).default([]),
    transitions: z.array(syncEntrySchema).default([]),
  })
  .strict();

export type SynchronizationMap = z.infer<typeof synchronizationMapSchema>;

// ---------------------------------------------------------------------------
// Validation report
// ---------------------------------------------------------------------------

export const TIMELINE_ISSUE_TYPES = [
  'overlap',
  'missing-asset',
  'dead-air',
  'timing-conflict',
  'track-conflict',
  'caption-conflict',
  'layer-conflict',
  'duration-mismatch',
  'transition-gap',
] as const;

export type TimelineIssueType = (typeof TIMELINE_ISSUE_TYPES)[number];

export const timelineIssueSchema = z
  .object({
    type: z.enum(TIMELINE_ISSUE_TYPES),
    severity: z.enum(['low', 'medium', 'high']),
    detail: z.string().min(1),
    sceneId: z.string().optional(),
    trackId: z.string().optional(),
    regionId: z.string().optional(),
    /** Id of the offending item (cue, caption, effect, layer, region, ...). */
    refId: z.string().optional(),
    startMs: z.number().int().nonnegative().optional(),
    endMs: z.number().int().positive().optional(),
  })
  .strict();

export type TimelineIssue = z.infer<typeof timelineIssueSchema>;

export const validationReportSchema = z
  .object({
    passed: z.boolean(),
    issues: z.array(timelineIssueSchema).default([]),
  })
  .strict();

export type ValidationReport = z.infer<typeof validationReportSchema>;

// ---------------------------------------------------------------------------
// Confidence and review
// ---------------------------------------------------------------------------

export const TIMELINE_REVIEW_METRICS = [
  'synchronization',
  'continuity',
  'timelineEfficiency',
  'captionTiming',
  'graphicTiming',
  'visualRhythm',
  'audioRhythm',
  'scenePacing',
  'completeness',
] as const;

export type TimelineReviewMetric = (typeof TIMELINE_REVIEW_METRICS)[number];

export const timelineScoresSchema = z
  .object({
    synchronization: z.number().min(0).max(1),
    continuity: z.number().min(0).max(1),
    timelineEfficiency: z.number().min(0).max(1),
    captionTiming: z.number().min(0).max(1),
    graphicTiming: z.number().min(0).max(1),
    visualRhythm: z.number().min(0).max(1),
    audioRhythm: z.number().min(0).max(1),
    scenePacing: z.number().min(0).max(1),
    completeness: z.number().min(0).max(1),
  })
  .strict();

export type TimelineScores = z.infer<typeof timelineScoresSchema>;

export const timelineConfidenceSchema = z
  .object({
    overall: z.number().min(0).max(1),
    scores: timelineScoresSchema,
    revision: z.number().int().nonnegative(),
  })
  .strict();

export type TimelineConfidence = z.infer<typeof timelineConfidenceSchema>;

export const timelineReviewSchema = z
  .object({
    schemaVersion: z.string().regex(/^\d+\.\d+\.\d+$/),
    planId: z.string().min(1),
    scores: z.object({
      synchronization: z.number().min(0).max(1),
      continuity: z.number().min(0).max(1),
      timelineEfficiency: z.number().min(0).max(1),
      captionTiming: z.number().min(0).max(1),
      graphicTiming: z.number().min(0).max(1),
      visualRhythm: z.number().min(0).max(1),
      audioRhythm: z.number().min(0).max(1),
      scenePacing: z.number().min(0).max(1),
      completeness: z.number().min(0).max(1),
      overall: z.number().min(0).max(1),
    }),
    issues: z.array(timelineIssueSchema).default([]),
    /** Timeline regions the revision loop must touch, nothing else. */
    affectedRegionIds: z.array(z.string()).default([]),
    passed: z.boolean(),
    revision: z.number().int().nonnegative(),
  })
  .strict();

export type TimelineReview = z.infer<typeof timelineReviewSchema>;

// ---------------------------------------------------------------------------
// Timeline plan
// ---------------------------------------------------------------------------

export const timelineSourceRefsSchema = z
  .object({
    researchReport: z.string().optional(),
    scriptReport: z.string().optional(),
    creativeBlueprint: z.string().optional(),
    scenePlan: z.string().min(1),
    visualPlan: z.string().min(1),
  })
  .strict();

export type TimelineSourceRefs = z.infer<typeof timelineSourceRefsSchema>;

/**
 * The TimelinePlan. The only source of truth for the Editing Director:
 * frame-accurate placement of every visual, transition, sound, subtitle,
 * animation, and effect before any creative editing occurs.
 */
export const timelinePlanSchema = z
  .object({
    schemaVersion: z.string().regex(/^\d+\.\d+\.\d+$/),
    planId: z.string().min(1),
    scriptId: z.string().min(1),
    sourceRefs: timelineSourceRefsSchema,
    metadata: timelineMetadataSchema,
    tracks: z.array(trackSchema).min(1),
    layers: z.array(layerDefinitionSchema).default([]),
    regions: z.array(timelineRegionSchema).min(1),
    cuePoints: z.array(cuePointSchema).default([]),
    transitions: z.array(transitionScheduleEntrySchema).default([]),
    effects: z.array(effectScheduleEntrySchema).default([]),
    captions: captionPlanSchema,
    graphics: graphicsPlanSchema,
    synchronization: synchronizationMapSchema,
    validation: validationReportSchema,
    confidence: timelineConfidenceSchema,
  })
  .strict();

export type TimelinePlan = z.infer<typeof timelinePlanSchema>;

// ---------------------------------------------------------------------------
// Builder input
// ---------------------------------------------------------------------------

export const timelineBuilderInputSchema = z
  .object({
    channel: channelConfigSchema,
    script: z.unknown(),
    scenePlan: z.unknown(),
    visualPlan: z.unknown(),
    fps: z.number().positive().optional(),
    resolution: resolutionSchema.optional(),
    aspectRatio: z.enum(ASPECT_RATIOS).optional(),
    timecodeMode: z.enum(TIMECODE_MODES).optional(),
    vfrAware: z.boolean().optional(),
    planId: z.string().min(1).optional(),
  })
  .strict();

export type TimelineBuilderInput = z.infer<typeof timelineBuilderInputSchema>;
