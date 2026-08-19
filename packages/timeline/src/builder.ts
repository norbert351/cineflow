import type {
  AspectRatio,
  ChannelConfig,
  CreativeBlueprint,
  ResearchReport,
  Resolution,
  ScenePlan,
  ScriptReport,
  TimelinePlan,
  VisualPlan,
} from '@cineflow/shared';
import { buildSequence } from '@cineflow/sequencing';
import { buildSynchronizationMap, type NarrationTimingEntry } from '@cineflow/synchronization';
import { buildLayerStack, buildStandardTracks } from '@cineflow/layers';
import { buildCuePlan } from '@cineflow/cues';
import { buildCaptionPlan } from '@cineflow/captions';
import { buildEffectsSchedule } from '@cineflow/effects-plan';
import { scoreTimeline, reviseTimeline, validationReportFor } from '@cineflow/timeline-review';
import { aspectRatioFor, buildTimelineMetadata, planIdFor } from './model.js';
import { assertValidTimelinePlan } from './validate.js';

/**
 * Timeline Builder. Assembles the frame-accurate TimelinePlan from the
 * ResearchReport, ScriptReport, CreativeBlueprint, ScenePlan, VisualPlan,
 * and channel configuration. It determines when every visual, transition,
 * sound, subtitle, animation, and effect occurs — and never trims, grades,
 * mixes, renders, or publishes.
 */

export interface TimelineBuilderOptions {
  channel: ChannelConfig;
  research?: ResearchReport;
  script: ScriptReport;
  creativeBlueprint?: CreativeBlueprint;
  scenePlan: ScenePlan;
  visualPlan: VisualPlan;
  fps?: number;
  resolution?: Resolution;
  aspectRatio?: AspectRatio;
  timecodeMode?: 'drop-frame' | 'non-drop-frame';
  vfrAware?: boolean;
  planId?: string;
  /**
   * Measured narration timing from the TTS layer. When provided, it is the
   * timing authority for the sync map: the editor places sentences using the
   * actual generated audio instead of the WPM estimate.
   */
  narrationAudio?: NarrationTimingEntry[];
}

export const DEFAULT_FPS = 30;
export const DEFAULT_RESOLUTION: Resolution = { width: 1920, height: 1080 };

export function buildTimelinePlan(options: TimelineBuilderOptions): TimelinePlan {
  const { channel, script, scenePlan, visualPlan } = options;
  const fps = options.fps ?? DEFAULT_FPS;
  const resolution = options.resolution ?? DEFAULT_RESOLUTION;

  // 1. Sequence the scenes: order, transitions, gaps, holds, pre/post-roll.
  const sequence = buildSequence({ channel, scenePlan, visualPlan });

  // 2. Build the layer stack and tracks.
  const tracks = buildStandardTracks();
  const layers = buildLayerStack({ sequence });

  // 3. Synchronize narration, music, sfx, silence, and transitions.
  const synchronization = buildSynchronizationMap({ channel, script, scenePlan, sequence, narrationAudio: options.narrationAudio });

  // 4. Plan captions, cues, graphics, and effects.
  const captions = buildCaptionPlan({ channel, sync: synchronization, scenePlan });
  const cuePlan = buildCuePlan({ channel, scenePlan, visualPlan, script, sequence });
  const effects = buildEffectsSchedule({ channel, scenePlan, visualPlan, sequence });

  const metadata = buildTimelineMetadata({
    fps,
    resolution,
    timecodeMode: options.timecodeMode,
    vfrAware: options.vfrAware,
    durationMs: sequence.totalDurationMs,
  });
  if (options.aspectRatio) {
    metadata.aspectRatio = options.aspectRatio;
  }

  const scriptId = visualPlan.scriptId;
  const planId = options.planId ?? planIdFor(scriptId);
  const passThreshold = channel.qualityGate.passThreshold / 10;
  const maxRevisions = channel.qualityGate.maxRevisions;

  let plan: TimelinePlan = {
    schemaVersion: '1.0.0',
    planId,
    scriptId,
    sourceRefs: {
      researchReport: options.research?.schemaVersion,
      scriptReport: script.schemaVersion,
      creativeBlueprint: options.creativeBlueprint?.schemaVersion,
      scenePlan: scenePlan.schemaVersion,
      visualPlan: visualPlan.schemaVersion,
    },
    metadata,
    tracks,
    layers,
    regions: sequence.regions,
    cuePoints: cuePlan.cuePoints,
    transitions: sequence.transitions,
    effects,
    captions,
    graphics: cuePlan.graphics,
    synchronization,
    validation: { passed: false, issues: [] },
    confidence: {
      overall: 0,
      scores: {
        synchronization: 0,
        continuity: 0,
        timelineEfficiency: 0,
        captionTiming: 0,
        graphicTiming: 0,
        visualRhythm: 0,
        audioRhythm: 0,
        scenePacing: 0,
        completeness: 0,
      },
      revision: 0,
    },
  };

  // 5. Validate, score, and revise only the affected regions until the
  //    quality threshold is met or the revision budget is exhausted.
  let revision = 0;
  let review = scoreTimeline(plan, { passThreshold, revision });
  while (!review.passed && revision < maxRevisions) {
    const revised = reviseTimeline(plan);
    plan = revised.plan;
    revision += 1;
    review = scoreTimeline(plan, { passThreshold, revision });
  }

  plan.validation = validationReportFor(plan);
  plan.confidence = {
    overall: review.scores.overall,
    scores: {
      synchronization: review.scores.synchronization,
      continuity: review.scores.continuity,
      timelineEfficiency: review.scores.timelineEfficiency,
      captionTiming: review.scores.captionTiming,
      graphicTiming: review.scores.graphicTiming,
      visualRhythm: review.scores.visualRhythm,
      audioRhythm: review.scores.audioRhythm,
      scenePacing: review.scores.scenePacing,
      completeness: review.scores.completeness,
    },
    revision,
  };

  return assertValidTimelinePlan(plan);
}

export { aspectRatioFor };
