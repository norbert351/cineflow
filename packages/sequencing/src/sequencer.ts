import type {
  ChannelConfig,
  ScenePlan,
  SceneTransition,
  SceneShot,
  TimelineRegion,
  TransitionScheduleEntry,
  VisualPlan,
} from '@cineflow/shared';

/**
 * Sequencing engine. Turns the ScenePlan order and the VisualPlan assets into
 * a frame-accurate clip sequence: clip order, scene order, transition
 * boundaries, gap handling, hold frames, freeze frames, pre-roll, post-roll,
 * and timeline anchors. It never edits media — it only places it.
 */

export interface TransitionSpec {
  type: SceneTransition;
  durationMs: number;
}

export interface ClipPlacement {
  clipId: string;
  sceneId: string;
  kind: 'video' | 'image';
  startMs: number;
  endMs: number;
  durationMs: number;
  /** Extra time the clip is held (static image or frozen last frame). */
  holdMs: number;
  /** True when the last frame of a motion asset is held to fill the scene. */
  freezeFrame: boolean;
  transitionIn: TransitionSpec | null;
  transitionOut: TransitionSpec | null;
  gapBeforeMs: number;
  assetRefs: string[];
}

export type AnchorKind = 'pre-roll' | 'post-roll' | 'scene-start' | 'scene-end' | 'chapter-start' | 'retention-event';

export interface TimelineAnchor {
  id: string;
  kind: AnchorKind;
  atMs: number;
  sceneId?: string;
  label: string;
}

export interface SequencePlan {
  clips: ClipPlacement[];
  regions: TimelineRegion[];
  anchors: TimelineAnchor[];
  transitions: TransitionScheduleEntry[];
  preRollMs: number;
  postRollMs: number;
  totalDurationMs: number;
}

export interface SequenceInput {
  channel: ChannelConfig;
  scenePlan: ScenePlan;
  visualPlan: VisualPlan;
}

/** Default handle time before the first scene and after the last. */
export const PRE_ROLL_MS = 800;
export const POST_ROLL_MS = 1200;
/** Gap inserted before scenes that ask for a beat of silence. */
export const SILENCE_GAP_MS = 400;
/** Final fade out applied after the last scene. */
export const FINAL_FADE_MS = 500;

const TRANSITION_DURATION_MS: Record<SceneTransition, number> = {
  'hard-cut': 0,
  'match-cut': 0,
  'l-cut': 0,
  'j-cut': 0,
  fade: 500,
  'cross-dissolve': 600,
  whip: 400,
  'graphic-match': 300,
  'invisible-cut': 100,
  hold: 0,
  silence: 0,
};

/** Transitions that roll outgoing and incoming clips over each other. */
const OVERLAP_TRANSITIONS: ReadonlySet<SceneTransition> = new Set<SceneTransition>([
  'fade',
  'cross-dissolve',
  'whip',
  'graphic-match',
  'invisible-cut',
]);

export function buildSequence(input: SequenceInput): SequencePlan {
  const { scenePlan, visualPlan } = input;
  const scenes = scenePlan.scenes;
  const visualById = new Map(visualPlan.scenes.map((scene) => [scene.sceneId, scene]));
  const timingById = new Map(scenePlan.timing.map((point) => [point.sceneId, point.durationSec]));

  const clips: ClipPlacement[] = [];
  const regions: TimelineRegion[] = [];
  const anchors: TimelineAnchor[] = [];
  const transitions: TransitionScheduleEntry[] = [];

  const preRollMs = PRE_ROLL_MS;
  const postRollMs = POST_ROLL_MS;

  regions.push({
    id: 'region-pre-roll',
    kind: 'pre-roll',
    startMs: 0,
    endMs: preRollMs,
    assetRefs: [],
    label: 'freeze first frame',
  });
  anchors.push({ id: 'anchor-pre-roll', kind: 'pre-roll', atMs: 0, label: 'pre-roll' });

  let previousNarrationRef: string | undefined;
  let prevEndMs = preRollMs;

  scenes.forEach((scene, index) => {
    const visual = visualById.get(scene.id);
    const durationSec = durationFor(scene, timingById, visual?.expectedDurationSec);
    const durationMs = Math.max(1000, Math.round(durationSec * 1000));
    const transitionType = visual?.transition ?? scene.transitionStyle;
    const transitionDurationMs = TRANSITION_DURATION_MS[transitionType]!;
    const gapBeforeMs = gapFor(scene, index, scenes);
    const overlapMs = gapBeforeMs === 0 && OVERLAP_TRANSITIONS.has(transitionType) ? transitionDurationMs : 0;

    const startMs = index === 0 ? preRollMs : prevEndMs + gapBeforeMs - overlapMs;
    const endMs = startMs + durationMs;
    const assetRefs = (visual?.selectedAssets ?? []).map((candidate) => assetRefFor(candidate));
    const kind = clipKindFor(scene);
    const { holdMs, freezeFrame } = holdFor(kind, visual, durationMs);

    clips.push({
      clipId: `clip-${scene.id}`,
      sceneId: scene.id,
      kind,
      startMs,
      endMs,
      durationMs,
      holdMs,
      freezeFrame,
      transitionIn: index === 0 ? null : { type: transitionType, durationMs: transitionDurationMs },
      transitionOut: null,
      gapBeforeMs,
      assetRefs,
    });

    regions.push({
      id: `region-${scene.id}`,
      kind: 'scene',
      startMs,
      endMs,
      sceneId: scene.id,
      assetRefs,
      label: scene.visualGoal,
    });

    if (holdMs > 0) {
      regions.push({
        id: `region-${scene.id}-hold`,
        kind: freezeFrame ? 'freeze' : 'hold',
        startMs: endMs - holdMs,
        endMs,
        sceneId: scene.id,
        assetRefs,
        label: freezeFrame ? 'freeze last frame' : 'static image hold',
      });
    }

    if (gapBeforeMs > 0) {
      regions.push({
        id: `region-${scene.id}-gap`,
        kind: 'gap',
        startMs: prevEndMs,
        endMs: startMs,
        sceneId: scene.id,
        assetRefs: [],
        label: 'silence gap',
      });
    }

    anchors.push({
      id: `anchor-scene-start-${scene.id}`,
      kind: 'scene-start',
      atMs: startMs,
      sceneId: scene.id,
      label: `scene ${index + 1}`,
    });
    anchors.push({
      id: `anchor-scene-end-${scene.id}`,
      kind: 'scene-end',
      atMs: endMs,
      sceneId: scene.id,
      label: `scene ${index + 1} end`,
    });

    if (index > 0 && scene.narrationRef !== previousNarrationRef) {
      anchors.push({
        id: `anchor-chapter-${scene.narrationRef}`,
        kind: 'chapter-start',
        atMs: startMs,
        sceneId: scene.id,
        label: `chapter ${scene.narrationRef}`,
      });
    }

    if (index > 0) {
      const from = scenes[index - 1]!;
      transitions.push({
        id: `transition-${from.id}-to-${scene.id}`,
        fromSceneId: from.id,
        toSceneId: scene.id,
        type: transitionType,
        durationMs: transitionDurationMs,
        boundaryMs: prevEndMs,
        overlapMs,
      });
      clips[index - 1]!.transitionOut = { type: transitionType, durationMs: transitionDurationMs };
    }

    previousNarrationRef = scene.narrationRef;
    prevEndMs = endMs;
  });

  // Final fade after the last scene.
  const lastClip = clips[clips.length - 1];
  if (lastClip) {
    lastClip.transitionOut = { type: 'fade', durationMs: FINAL_FADE_MS };
  }

  const totalDurationMs = prevEndMs + postRollMs;
  regions.push({
    id: 'region-post-roll',
    kind: 'post-roll',
    startMs: prevEndMs,
    endMs: totalDurationMs,
    assetRefs: [],
    label: 'freeze last frame',
  });
  anchors.push({ id: 'anchor-post-roll', kind: 'post-roll', atMs: prevEndMs, label: 'post-roll' });

  // Retention events on a fixed cadence, snapped to scene boundaries.
  // A tick landing inside the final clip would snap to the timeline's end
  // and overflow the last region, so those fall back to the scene start.
  const cadenceMs = input.channel.pacing.retentionEventEverySec * 1000;
  const ANCHOR_MARGIN_MS = 500;
  for (let at = cadenceMs; at < prevEndMs; at += cadenceMs) {
    const host = [...clips].reverse().find((clip) => clip.endMs >= at);
    if (!host) continue;
    const endBoundary = host.endMs;
    const atMs = endBoundary <= prevEndMs - ANCHOR_MARGIN_MS ? endBoundary : host.startMs;
    anchors.push({
      id: `anchor-retention-${at}`,
      kind: 'retention-event',
      atMs,
      sceneId: host.sceneId,
      label: 'retention event',
    });
  }

  return {
    clips,
    regions,
    anchors,
    transitions,
    preRollMs,
    postRollMs,
    totalDurationMs,
  };
}

function durationFor(scene: SceneShot, timingById: Map<string, number>, visualDurationSec: number | undefined): number {
  const timed = timingById.get(scene.id);
  if (timed !== undefined && timed > 0) return timed;
  if (visualDurationSec !== undefined && visualDurationSec > 0) return visualDurationSec;
  return Math.max(1, scene.estimatedDurationSec);
}

function gapFor(scene: SceneShot, index: number, scenes: readonly SceneShot[]): number {
  if (scene.silenceOpportunity) return SILENCE_GAP_MS;
  if (index > 0 && scenes[index - 1]!.transitionStyle === 'silence') return SILENCE_GAP_MS;
  return 0;
}

function clipKindFor(scene: SceneShot): 'video' | 'image' {
  return scene.requiredVisualType === 'stock-video' ? 'video' : 'image';
}

function holdFor(
  kind: 'video' | 'image',
  visual: VisualPlan['scenes'][number] | undefined,
  durationMs: number,
): { holdMs: number; freezeFrame: boolean } {
  if (kind === 'image') return { holdMs: durationMs, freezeFrame: false };
  const asset = visual?.selectedAssets[0]?.asset;
  if (asset?.durationMs !== undefined && asset.durationMs > 0 && asset.durationMs < durationMs) {
    return { holdMs: durationMs - asset.durationMs, freezeFrame: true };
  }
  return { holdMs: 0, freezeFrame: false };
}

export function assetRefFor(candidate: { asset: { provider: string; providerItemId: string } }): string {
  return `${candidate.asset.provider}:${candidate.asset.providerItemId}`;
}
