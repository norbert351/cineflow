import type {
  ChannelConfig,
  EditPlan,
  EditDecision,
  EffectKind,
  MotionKind,
  RenderPlan,
  RenderTransition,
  RenderVideoTrack,
  RenderAudioTrack,
  RenderGraphicTrack,
  SceneTransition,
  TimelinePlan,
  TransitionType,
} from '@cineflow/shared';
import { renderPlanSchema } from '@cineflow/shared';
import { hashObject } from './hash.js';

export const RENDER_VERSION = '11.0.0';

export interface RenderConfig {
  resolution?: { width: number; height: number };
  fps?: number;
  aspectRatio?: '16:9' | '9:16' | '1:1';
  format?: 'mp4' | 'webm' | 'mov';
  videoCodec?: 'h264' | 'h265' | 'vp9';
  audioCodec?: 'aac' | 'opus';
  quality?: { crf?: number; preset?: string; audioBitrateKbps?: number };
  provider?: 'ffmpeg' | 'remotion';
  providerVersion?: string;
  title?: string;
}

export interface RenderPlanInput {
  editPlan: EditPlan;
  timelinePlan: TimelinePlan;
  channel: ChannelConfig;
  /** assetRef -> local file path for video and image assets. */
  assetPaths?: Record<string, string>;
  /** Audio source paths keyed 'vo:<sceneId>', 'music:<entryId>', 'sfx:<entryId>', 'ambient:<sceneId>'. */
  audioPaths?: Record<string, string>;
  /** assetRef -> media kind. Defaults to 'video'. */
  assetKinds?: Record<string, 'video' | 'image'>;
  config?: RenderConfig;
}

const TRANSITION_MAP: Record<SceneTransition, TransitionType> = {
  'hard-cut': 'hard-cut',
  'match-cut': 'match',
  'cross-dissolve': 'cross-dissolve',
  fade: 'fade',
  'graphic-match': 'match',
  whip: 'fade',
  'invisible-cut': 'hard-cut',
  hold: 'hard-cut',
  'l-cut': 'hard-cut',
  'j-cut': 'hard-cut',
  silence: 'fade',
};

/** Motion kinds the render pipeline can execute, keyed by effect kind. */
const MOTION_KIND_MAP: Partial<Record<EffectKind, MotionKind>> = {
  'ken-burns': 'ken-burns',
  pan: 'pan',
  zoom: 'zoom',
  parallax: 'parallax',
  'motion-blur': 'motion-blur',
};

const MOTION_RANGES: Record<MotionKind, { from: Record<string, number>; to: Record<string, number> }> = {
  'ken-burns': { from: { scale: 1 }, to: { scale: 1.12 } },
  'push-in': { from: { scale: 1 }, to: { scale: 1.2 } },
  'pull-out': { from: { scale: 1.2 }, to: { scale: 1 } },
  pan: { from: { x: -0.02 }, to: { x: 0.02 } },
  tilt: { from: { y: -0.02 }, to: { y: 0.02 } },
  zoom: { from: { scale: 1 }, to: { scale: 1.2 } },
  parallax: { from: { scale: 1, x: 0 }, to: { scale: 1.08, x: 0.01 } },
  'motion-blur': { from: { scale: 1 }, to: { scale: 1 } },
};

function decisionsForRegion(plan: EditPlan, regionId: string): EditDecision[] {
  return plan.decisions.filter((decision) => decision.regionId === regionId || decision.params?.regionId === regionId);
}

function numberParam(decision: EditDecision | undefined, key: string, fallback: number): number {
  if (!decision) return fallback;
  const value = decision.params[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function compileVideoTracks(plan: EditPlan, timeline: TimelinePlan, assetPaths: Record<string, string>, assetKinds: Record<string, 'video' | 'image'>): RenderVideoTrack[] {
  const scenes = timeline.regions
    .filter((region) => region.kind === 'scene')
    .sort((a, b) => a.startMs - b.startMs);

  return scenes.map((region) => {
    const decisions = decisionsForRegion(plan, region.id);
    const zoom = decisions.find((d) => d.type === 'zoom');
    const panDecision = decisions.find((d) => d.type === 'pan');
    const cropDecision = decisions.find((d) => d.type === 'crop');
    const overlay = decisions.find((d) => d.type === 'overlay');
    const freeze = decisions.find((d) => d.type === 'freeze-frame');
    const speed = decisions.find((d) => d.type === 'speed-change');
    const assetRef = region.assetRefs[0] ?? '';

    const motion = plan.motionMap.entries
      .filter((entry) => entry.sceneId === region.sceneId)
      .map((entry) => {
        const renderKind = MOTION_KIND_MAP[entry.kind];
        if (!renderKind) return undefined;
        const range = MOTION_RANGES[renderKind];
        return {
          kind: renderKind,
          startMs: entry.startMs,
          endMs: entry.endMs,
          from: range.from,
          to: range.to,
          easing: 'ease-in-out' as const,
        };
      })
      .filter((entry): entry is NonNullable<typeof entry> => entry !== undefined);

    const transform = {
      scale: zoom ? Math.max(1, numberParam(zoom, 'scale', 1.15)) : 1,
      x: panDecision ? numberParam(panDecision, 'x', 0) : 0,
      y: panDecision ? numberParam(panDecision, 'y', 0) : 0,
      rotation: numberParam(overlay, 'rotation', 0),
      opacity: overlay ? numberParam(overlay, 'opacity', 0.9) : 1,
      blendMode: (overlay?.params.blendMode as 'normal' | 'multiply' | 'screen' | 'overlay' | 'soft-light' | 'hard-light' | undefined) ?? 'normal',
      crop: cropDecision
        ? {
            x: numberParam(cropDecision, 'x', 0),
            y: numberParam(cropDecision, 'y', 0),
            width: numberParam(cropDecision, 'width', region.endMs - region.startMs),
            height: numberParam(cropDecision, 'height', region.endMs - region.startMs),
          }
        : undefined,
    };

    return {
      id: `vt-${region.id}`,
      kind: assetKinds[assetRef] ?? 'video',
      assetRef: assetRef || undefined,
      sourcePath: assetPaths[assetRef],
      startMs: region.startMs,
      endMs: region.endMs,
      sourceInMs: 0,
      sourceOutMs: region.endMs - region.startMs,
      transform,
      motion,
      freezeFrameMs: freeze ? numberParam(freeze, 'holdMs', 1000) : undefined,
      speed: speed ? numberParam(speed, 'rate', 1) : 1,
    };
  });
}

function compileTransitions(plan: EditPlan, timeline: TimelinePlan): RenderTransition[] {
  return plan.transitionMap.entries.map((entry, index) => {
    const scheduled = timeline.transitions.find((t) => t.fromSceneId === entry.fromSceneId && t.toSceneId === entry.toSceneId);
    return {
      id: `tr-${index + 1}`,
      atMs: scheduled?.boundaryMs ?? 0,
      type: TRANSITION_MAP[entry.type],
      durationMs: entry.durationMs,
      fromTrackId: `vt-region-${entry.fromSceneId}`,
      toTrackId: `vt-region-${entry.toSceneId}`,
    };
  });
}

function compileAudioTracks(plan: EditPlan, timeline: TimelinePlan, audioPaths: Record<string, string>): RenderAudioTrack[] {
  const tracks: RenderAudioTrack[] = [];

  // Voiceover: one track per scene, covering its narration span.
  const narrationByScene = new Map<string, TimelinePlan['synchronization']['narration']>();
  for (const sentence of timeline.synchronization.narration) {
    const list = narrationByScene.get(sentence.sceneId) ?? [];
    list.push(sentence);
    narrationByScene.set(sentence.sceneId, list);
  }
  for (const [sceneId, sentences] of narrationByScene) {
    const startMs = Math.min(...sentences.map((s) => s.startMs));
    const endMs = Math.max(...sentences.map((s) => s.endMs));
    tracks.push({
      id: `vo-${sceneId}`,
      kind: 'voiceover',
      assetRef: `vo:${sceneId}`,
      sourcePath: audioPaths[`vo:${sceneId}`],
      startMs,
      endMs,
      volume: 1,
      fadeInMs: 0,
      fadeOutMs: 100,
    });
  }

  // Music from the sync schedule.
  for (const entry of timeline.synchronization.music) {
    tracks.push({
      id: `music-${entry.id}`,
      kind: 'music',
      assetRef: `music:${entry.id}`,
      sourcePath: audioPaths[`music:${entry.id}`],
      startMs: entry.startMs,
      endMs: entry.endMs,
      volume: 0.6,
      fadeInMs: 400,
      fadeOutMs: 800,
    });
  }

  // SFX from the sync schedule and sfx-cue interactions.
  for (const entry of timeline.synchronization.sfx) {
    tracks.push({
      id: `sfx-${entry.id}`,
      kind: 'sfx',
      assetRef: `sfx:${entry.id}`,
      sourcePath: audioPaths[`sfx:${entry.id}`],
      startMs: entry.startMs,
      endMs: entry.endMs,
      volume: 0.8,
      fadeInMs: 0,
      fadeOutMs: 0,
    });
  }
  for (const interaction of plan.audioInteractionMap.entries.filter((entry) => entry.kind === 'sfx-cue')) {
    tracks.push({
      id: `sfx-cue-${interaction.interactionId}`,
      kind: 'sfx',
      assetRef: `sfx:${interaction.interactionId}`,
      sourcePath: audioPaths[`sfx:${interaction.interactionId}`],
      startMs: interaction.startMs,
      endMs: interaction.endMs,
      volume: 0.8,
      fadeInMs: 0,
      fadeOutMs: 0,
    });
  }

  // Ambient layers and silence from the audio interaction map.
  for (const interaction of plan.audioInteractionMap.entries.filter((entry) => entry.kind === 'ambient-layer')) {
    tracks.push({
      id: `ambient-${interaction.interactionId}`,
      kind: 'ambient',
      assetRef: `ambient:${interaction.sceneId}`,
      sourcePath: audioPaths[`ambient:${interaction.sceneId}`],
      startMs: interaction.startMs,
      endMs: interaction.endMs,
      volume: 0.4,
      fadeInMs: 300,
      fadeOutMs: 300,
    });
  }
  for (const interaction of plan.audioInteractionMap.entries.filter((entry) => entry.kind === 'silence')) {
    tracks.push({
      id: `silence-${interaction.interactionId}`,
      kind: 'ambient',
      startMs: interaction.startMs,
      endMs: interaction.endMs,
      volume: 0,
      silenceMs: interaction.endMs - interaction.startMs,
      fadeInMs: 0,
      fadeOutMs: 0,
    });
  }

  // Ducking: attach to music tracks that overlap a ducked region.
  for (const interaction of plan.audioInteractionMap.entries.filter((entry) => entry.kind === 'voiceover-ducking')) {
    const reductionDb = typeof interaction.params.reductionDb === 'number' ? interaction.params.reductionDb : 6;
    for (const track of tracks) {
      if (track.kind !== 'music') continue;
      if (track.startMs < interaction.endMs && track.endMs > interaction.startMs) {
        track.ducking = { against: 'voiceover', reductionDb };
      }
    }
  }

  return tracks;
}

function compileCaptions(plan: EditPlan, timeline: TimelinePlan, channel: ChannelConfig): RenderPlan['captions'] {
  const safeZone = channel.platform.targets.includes('tiktok') || channel.platform.targets.includes('instagram') ? ('phone' as const) : ('tv' as const);
  return {
    enabled: channel.captions.enabled,
    style: {
      fontFamily: 'Inter',
      fontSize: 48,
      fontWeight: 400,
      position: (channel.captions.style as RenderPlan['captions'] extends infer C ? (C extends { style: { position: string } } ? C['style']['position'] : never) : never) ?? 'bottom-center',
      color: '#ffffff',
      highlightColor: channel.brand.colors[0] ?? '#ff00ff',
      backgroundOpacity: 0.5,
      safeZone,
    },
    entries: timeline.captions.entries.map((entry, index) => ({
      startMs: entry.startMs,
      endMs: entry.endMs,
      text: entry.text,
      highlightWordIndex: index % 2 === 0 ? Math.floor(entry.text.split(' ').length / 2) : undefined,
      animation: 'none',
    })),
  };
}

const POSITION_MAP: Record<string, string> = {
  'bottom-left': 'bottom-left',
  'bottom-center': 'bottom-center',
  'bottom-right': 'bottom-right',
  'top-left': 'top-left',
  'top-center': 'top-center',
  'top-right': 'top-right',
  center: 'center',
};

const GRAPHIC_KIND_MAP: Record<string, RenderGraphicTrack['kind']> = {
  'lower-third': 'lower-third',
  label: 'label',
  callout: 'callout',
  chart: 'chart',
  diagram: 'diagram',
  infographic: 'infographic',
  title: 'title',
  progress: 'progress',
  'timeline-marker': 'progress',
  'map-overlay': 'map',
  caption: 'text-overlay',
  'end-screen': 'title',
};

function compileGraphics(plan: EditPlan, timeline: TimelinePlan): RenderGraphicTrack[] {
  return timeline.graphics.entries.map((entry) => ({
    id: `gr-${entry.id}`,
    kind: GRAPHIC_KIND_MAP[entry.kind] ?? 'text-overlay',
    startMs: entry.startMs,
    endMs: entry.endMs,
    text: entry.config?.text ?? entry.cueRef,
    config: {
      position: (POSITION_MAP[entry.config?.position ?? 'bottom-left'] ?? 'bottom-left') as RenderGraphicTrack['config'] extends infer C
        ? C extends { position: string }
          ? C['position']
          : never
        : never,
      fontFamily: entry.config?.font ?? 'Inter',
      fontSize: 36,
      fontWeight: 600,
      color: entry.config?.color ?? '#ffffff',
      animation: (['none', 'fade-in', 'slide-in', 'pop'].includes(entry.config?.animation ?? '') ? entry.config?.animation : 'fade-in') as RenderGraphicTrack['config'] extends infer C
        ? C extends { animation: string }
          ? C['animation']
          : never
        : never,
    },
    data: {},
  }));
}

function compileFonts(channel: ChannelConfig): RenderPlan['fonts'] {
  const seen = new Set<string>();
  const fonts: RenderPlan['fonts'] = [];
  for (const family of [channel.brand.fonts.heading, channel.brand.fonts.body]) {
    if (!family || seen.has(family)) continue;
    seen.add(family);
    fonts.push({ family, weights: [400, 700], license: 'open', fallback: 'sans-serif' });
  }
  if (fonts.length === 0) {
    fonts.push({ family: 'Inter', weights: [400, 700], license: 'open', fallback: 'sans-serif' });
  }
  return fonts;
}

function defaultResolution(aspectRatio: '16:9' | '9:16' | '1:1'): { width: number; height: number } {
  switch (aspectRatio) {
    case '9:16':
      return { width: 1080, height: 1920 };
    case '1:1':
      return { width: 1080, height: 1080 };
    default:
      return { width: 1920, height: 1080 };
  }
}

/**
 * Deterministic RenderPlan compiler. Maps the approved EditPlan plus the
 * timeline structure into literal rendering instructions. No creative
 * decisions happen here: every value traces to the EditPlan, the TimelinePlan,
 * the channel, or the render configuration.
 */
export function compileRenderPlan(input: RenderPlanInput): RenderPlan {
  const { editPlan, timelinePlan, channel } = input;
  const config = input.config ?? {};
  const assetPaths = input.assetPaths ?? {};
  const assetKinds = input.assetKinds ?? {};
  const audioPaths = input.audioPaths ?? {};

  const aspectRatio = config.aspectRatio ?? '16:9';
  const resolution = config.resolution ?? defaultResolution(aspectRatio);

  const plan: RenderPlan = {
    schemaVersion: '1.0.0',
    renderPlanId: `render-plan-${editPlan.editPlanId}`,
    editPlanId: editPlan.editPlanId,
    timelineId: timelinePlan.planId,
    project: {
      title: config.title ?? channel.name,
      durationMs: timelinePlan.metadata.durationMs,
      resolution,
      fps: config.fps ?? 30,
      aspectRatio,
      timecodeMode: timelinePlan.metadata.timecodeMode,
    },
    output: {
      format: config.format ?? 'mp4',
      videoCodec: config.videoCodec ?? 'h264',
      audioCodec: config.audioCodec ?? 'aac',
      quality: {
        crf: config.quality?.crf ?? 20,
        preset: (config.quality?.preset as RenderPlan['output']['quality'] extends infer Q ? (Q extends { preset: string } ? Q['preset'] : never) : never) ?? 'fast',
        audioBitrateKbps: config.quality?.audioBitrateKbps ?? 192,
      },
    },
    videoTracks: compileVideoTracks(editPlan, timelinePlan, assetPaths, assetKinds),
    transitions: compileTransitions(editPlan, timelinePlan),
    audioTracks: compileAudioTracks(editPlan, timelinePlan, audioPaths),
    captions: compileCaptions(editPlan, timelinePlan, channel),
    graphics: compileGraphics(editPlan, timelinePlan),
    fonts: compileFonts(channel),
    hashes: {
      editPlanHash: hashObject(editPlan),
      configHash: hashObject({ channel, config }),
    },
    versions: {
      renderVersion: RENDER_VERSION,
      provider: config.provider ?? 'ffmpeg',
      providerVersion: config.providerVersion ?? '6.1.1',
    },
  };

  // Self-referential deterministic hash: hash the plan without its own hash.
  const { renderPlanHash: _ignored, ...planForHash } = plan as { renderPlanHash?: string } & Record<string, unknown>;
  void _ignored;
  const renderPlanHash = hashObject(planForHash);

  return renderPlanSchema.parse({ ...plan, hashes: { ...plan.hashes, renderPlanHash } });
}
