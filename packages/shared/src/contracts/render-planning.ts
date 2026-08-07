import { z } from 'zod';

/**
 * Phase 11 rendering contracts. The RenderPlan is the deterministic bridge
 * between the approved EditPlan and a renderer. The renderer never makes
 * creative decisions: it executes the RenderPlan literally. The RenderManifest
 * (render-output.v1) records what was produced and everything needed to
 * reproduce it.
 */

// ---------------------------------------------------------------------------
// Render errors
// ---------------------------------------------------------------------------

export const RENDER_JOB_STATES = [
  'queued',
  'preparing',
  'rendering',
  'finalizing',
  'validating',
  'completed',
  'failed',
  'cancelled',
] as const;

export type RenderJobState = (typeof RENDER_JOB_STATES)[number];

export const renderErrorSchema = z
  .object({
    code: z.string().min(1),
    stage: z.enum(['asset-resolution', 'media-preparation', 'composition', 'audio', 'captions', 'graphics', 'encode', 'finalize', 'validation']),
    provider: z.string().optional(),
    asset: z.string().optional(),
    command: z.string().optional(),
    recoverable: z.boolean(),
    retryable: z.boolean(),
    message: z.string().min(1),
  })
  .strict();

export type RenderError = z.infer<typeof renderErrorSchema>;

// ---------------------------------------------------------------------------
// Motion and transform instructions
// ---------------------------------------------------------------------------

export const MOTION_KINDS = [
  'ken-burns',
  'push-in',
  'pull-out',
  'pan',
  'tilt',
  'zoom',
  'parallax',
  'motion-blur',
] as const;

export type MotionKind = (typeof MOTION_KINDS)[number];

export const motionInstructionSchema = z
  .object({
    kind: z.enum(MOTION_KINDS),
    startMs: z.number().nonnegative(),
    endMs: z.number().nonnegative(),
    from: z.record(z.string(), z.number()).default({}),
    to: z.record(z.string(), z.number()).default({}),
    easing: z.enum(['linear', 'ease-in', 'ease-out', 'ease-in-out']).default('linear'),
  })
  .strict();

export type MotionInstruction = z.infer<typeof motionInstructionSchema>;

export const VIDEO_BLEND_MODES = ['normal', 'multiply', 'screen', 'overlay', 'soft-light', 'hard-light'] as const;

export const videoTransformSchema = z
  .object({
    scale: z.number().positive().default(1),
    x: z.number().default(0),
    y: z.number().default(0),
    rotation: z.number().default(0),
    opacity: z.number().min(0).max(1).default(1),
    blendMode: z.enum(VIDEO_BLEND_MODES).default('normal'),
    crop: z
      .object({
        x: z.number(),
        y: z.number(),
        width: z.number().positive(),
        height: z.number().positive(),
      })
      .optional(),
  })
  .strict();

export type VideoTransform = z.infer<typeof videoTransformSchema>;

// ---------------------------------------------------------------------------
// Tracks
// ---------------------------------------------------------------------------

export const renderVideoTrackSchema = z
  .object({
    id: z.string().min(1),
    kind: z.enum(['video', 'image', 'generated']),
    assetRef: z.string().optional(),
    sourcePath: z.string().optional(),
    startMs: z.number().nonnegative(),
    endMs: z.number().nonnegative(),
    sourceInMs: z.number().nonnegative().default(0),
    sourceOutMs: z.number().nonnegative().optional(),
    transform: videoTransformSchema.optional(),
    motion: z.array(motionInstructionSchema).default([]),
    freezeFrameMs: z.number().nonnegative().optional(),
    speed: z.number().positive().default(1),
  })
  .strict();

export type RenderVideoTrack = z.infer<typeof renderVideoTrackSchema>;

export const TRANSITION_TYPES = ['hard-cut', 'fade', 'cross-dissolve', 'dip-to-black', 'dip-to-white', 'match'] as const;

export type TransitionType = (typeof TRANSITION_TYPES)[number];

export const renderTransitionSchema = z
  .object({
    id: z.string().min(1),
    atMs: z.number().nonnegative(),
    type: z.enum(TRANSITION_TYPES),
    durationMs: z.number().nonnegative().default(0),
    fromTrackId: z.string().min(1),
    toTrackId: z.string().min(1),
  })
  .strict();

export type RenderTransition = z.infer<typeof renderTransitionSchema>;

export const AUDIO_TRACK_KINDS = ['voiceover', 'music', 'sfx', 'ambient'] as const;

export const renderAudioTrackSchema = z
  .object({
    id: z.string().min(1),
    kind: z.enum(AUDIO_TRACK_KINDS),
    assetRef: z.string().optional(),
    sourcePath: z.string().optional(),
    startMs: z.number().nonnegative(),
    endMs: z.number().nonnegative(),
    volume: z.number().min(0).max(1).default(1),
    fadeInMs: z.number().nonnegative().default(0),
    fadeOutMs: z.number().nonnegative().default(0),
    ducking: z
      .object({
        against: z.enum(['voiceover']),
        reductionDb: z.number().positive(),
      })
      .optional(),
    normalizationDb: z.number().optional(),
    silenceMs: z.number().nonnegative().optional(),
  })
  .strict();

export type RenderAudioTrack = z.infer<typeof renderAudioTrackSchema>;

export const CAPTION_ANIMATIONS = ['none', 'fade-in', 'pop', 'slide-up', 'highlight-word'] as const;

export const renderCaptionEntrySchema = z
  .object({
    startMs: z.number().nonnegative(),
    endMs: z.number().nonnegative(),
    text: z.string().min(1),
    highlightWordIndex: z.number().nonnegative().optional(),
    animation: z.enum(CAPTION_ANIMATIONS).default('none'),
  })
  .strict();

export type RenderCaptionEntry = z.infer<typeof renderCaptionEntrySchema>;

export const renderCaptionStyleSchema = z
  .object({
    fontFamily: z.string().default('Inter'),
    fontSize: z.number().positive().default(48),
    fontWeight: z.number().positive().default(400),
    position: z.enum(['bottom-center', 'bottom-left', 'bottom-right', 'top-center']).default('bottom-center'),
    color: z.string().default('#ffffff'),
    highlightColor: z.string().default('#ff00ff'),
    backgroundOpacity: z.number().min(0).max(1).default(0.5),
    safeZone: z.enum(['tv', 'phone', 'none']).default('tv'),
  })
  .strict();

export type RenderCaptionStyle = z.infer<typeof renderCaptionStyleSchema>;

export const GRAPHIC_KINDS = [
  'lower-third',
  'label',
  'callout',
  'map',
  'chart',
  'diagram',
  'infographic',
  'progress',
  'title',
  'text-overlay',
] as const;

export type GraphicKind = (typeof GRAPHIC_KINDS)[number];

export const renderGraphicTrackSchema = z
  .object({
    id: z.string().min(1),
    kind: z.enum(GRAPHIC_KINDS),
    startMs: z.number().nonnegative(),
    endMs: z.number().nonnegative(),
    text: z.string().optional(),
    config: z
      .object({
        position: z.enum(['bottom-left', 'bottom-center', 'bottom-right', 'top-left', 'top-center', 'top-right', 'center']).default('bottom-left'),
        fontFamily: z.string().default('Inter'),
        fontSize: z.number().positive().default(36),
        fontWeight: z.number().positive().default(600),
        color: z.string().default('#ffffff'),
        background: z.string().optional(),
        animation: z.enum(['none', 'fade-in', 'slide-in', 'pop']).default('none'),
      })
      .optional(),
    data: z.record(z.string(), z.unknown()).default({}),
  })
  .strict();

export type RenderGraphicTrack = z.infer<typeof renderGraphicTrackSchema>;

export const fontRegistryEntrySchema = z
  .object({
    family: z.string().min(1),
    weights: z.array(z.number().positive()).default([400]),
    license: z.enum(['open', 'commercial', 'unknown']),
    fallback: z.string().min(1),
    sourcePath: z.string().optional(),
  })
  .strict();

export type FontRegistryEntry = z.infer<typeof fontRegistryEntrySchema>;

// ---------------------------------------------------------------------------
// RenderPlan
// ---------------------------------------------------------------------------

export const renderPlanSchema = z
  .object({
    schemaVersion: z.literal('1.0.0'),
    renderPlanId: z.string().min(1),
    editPlanId: z.string().min(1),
    timelineId: z.string().min(1),
    project: z
      .object({
        title: z.string().min(1),
        durationMs: z.number().positive(),
        resolution: z.object({ width: z.number().positive(), height: z.number().positive() }),
        fps: z.number().positive(),
        aspectRatio: z.enum(['16:9', '9:16', '1:1']),
        timecodeMode: z.enum(['non-drop-frame', 'drop-frame']).default('non-drop-frame'),
      })
      .strict(),
    output: z
      .object({
        format: z.enum(['mp4', 'webm', 'mov']).default('mp4'),
        videoCodec: z.enum(['h264', 'h265', 'vp9']).default('h264'),
        audioCodec: z.enum(['aac', 'opus']).default('aac'),
        quality: z
          .object({
            crf: z.number().int().min(0).max(51).default(20),
            preset: z.enum(['ultrafast', 'superfast', 'veryfast', 'faster', 'fast', 'medium', 'slow', 'veryslow']).default('fast'),
            videoBitrateKbps: z.number().positive().optional(),
            audioBitrateKbps: z.number().positive().default(192),
          })
          .optional(),
      })
      .strict(),
    videoTracks: z.array(renderVideoTrackSchema).default([]),
    transitions: z.array(renderTransitionSchema).default([]),
    audioTracks: z.array(renderAudioTrackSchema).default([]),
    captions: z
      .object({
        enabled: z.boolean().default(true),
        style: renderCaptionStyleSchema.optional(),
        entries: z.array(renderCaptionEntrySchema).default([]),
      })
      .optional(),
    graphics: z.array(renderGraphicTrackSchema).default([]),
    fonts: z.array(fontRegistryEntrySchema).default([]),
    hashes: z
      .object({
        editPlanHash: z.string().min(1),
        configHash: z.string().min(1),
        renderPlanHash: z.string().min(1).optional(),
      })
      .strict(),
    versions: z
      .object({
        renderVersion: z.string().min(1),
        provider: z.enum(['ffmpeg', 'remotion']),
        providerVersion: z.string().min(1),
      })
      .strict(),
  })
  .strict();

export type RenderPlan = z.infer<typeof renderPlanSchema>;

// ---------------------------------------------------------------------------
// RenderManifest (render-output.v1)
// ---------------------------------------------------------------------------

export const renderManifestSchema = z
  .object({
    schemaVersion: z.literal('1.0.0'),
    renderPlanId: z.string().min(1),
    editPlanId: z.string().min(1),
    timelineId: z.string().min(1),
    productionId: z.string().optional(),
    artifact: z
      .object({
        path: z.string().min(1),
        sizeBytes: z.number().nonnegative(),
        durationMs: z.number().nonnegative(),
        resolution: z.object({ width: z.number().positive(), height: z.number().positive() }),
        fps: z.number().positive(),
        videoCodec: z.string().min(1),
        audioStreams: z.array(z.object({ codec: z.string(), channels: z.number().positive(), sampleRate: z.number().positive() })).default([]),
        hasAudio: z.boolean(),
      })
      .strict(),
    provider: z
      .object({
        id: z.enum(['ffmpeg', 'remotion']),
        version: z.string().min(1),
        ffmpegVersion: z.string().optional(),
      })
      .strict(),
    render: z
      .object({
        version: z.string().min(1),
        durationMs: z.number().nonnegative(),
        startedAt: z.string(),
        finishedAt: z.string(),
      })
      .strict(),
    validation: z
      .object({
        passed: z.boolean(),
        checks: z.array(z.object({ name: z.string(), passed: z.boolean(), detail: z.string().optional() })).default([]),
        checksums: z.object({ sha256: z.string().min(1) }),
        blackFrames: z.number().nonnegative().default(0),
        corruptedFrames: z.number().nonnegative().default(0),
        clippedSamples: z.number().nonnegative().default(0),
      })
      .strict(),
    reproducibility: z
      .object({
        editPlanHash: z.string().min(1),
        renderPlanHash: z.string().min(1),
        assetHashes: z.record(z.string(), z.string()).default({}),
        configurationHash: z.string().min(1),
        timestamp: z.string(),
      })
      .strict(),
  })
  .strict();

export type RenderManifest = z.infer<typeof renderManifestSchema>;
