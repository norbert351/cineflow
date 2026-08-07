import type { ChannelConfig, EffectKind, EffectScheduleEntry, ScenePlan, VisualPlan } from '@cineflow/shared';
import type { SequencePlan } from '@cineflow/sequencing';

/**
 * Effects planner. Schedules effects only — zoom, pan, blur, glow, vignette,
 * camera shake, speed ramp, Ken Burns, parallax, mask, and motion blur.
 * Nothing here ever executes an effect.
 */

export interface EffectsScheduleInput {
  channel: ChannelConfig;
  scenePlan: ScenePlan;
  visualPlan: VisualPlan;
  sequence: SequencePlan;
}

interface PlannedEffect {
  kind: EffectKind;
  params: Record<string, number | string | boolean>;
  priority: number;
  /** Fraction of the scene the effect spans. */
  span: number;
}

export function buildEffectsSchedule(input: EffectsScheduleInput): EffectScheduleEntry[] {
  const { channel, scenePlan, visualPlan, sequence } = input;
  const visualById = new Map(visualPlan.scenes.map((scene) => [scene.sceneId, scene]));
  const sceneById = new Map(scenePlan.scenes.map((scene) => [scene.id, scene]));
  const effects: EffectScheduleEntry[] = [];

  for (const clip of sequence.clips) {
    const scene = sceneById.get(clip.sceneId);
    const visual = visualById.get(clip.sceneId);
    if (!scene) continue;

    const planned = planEffectsFor(scene, visual, channel);
    let counter = 0;
    for (const entry of planned) {
      const startMs = clip.startMs;
      const spanMs = Math.max(1, Math.round(clip.durationMs * entry.span));
      const endMs = Math.min(clip.endMs, startMs + spanMs);
      effects.push({
        id: `${clip.sceneId}-${entry.kind}-${counter++}`,
        kind: entry.kind,
        sceneId: clip.sceneId,
        assetRef: visual?.selectedAssets[0] ? `${visual.selectedAssets[0].asset.provider}:${visual.selectedAssets[0].asset.providerItemId}` : undefined,
        startMs,
        endMs,
        params: entry.params,
        keyframes: [],
        priority: entry.priority,
      });
    }
  }

  return effects;
}

function planEffectsFor(
  scene: ScenePlan['scenes'][number],
  visual: VisualPlan['scenes'][number] | undefined,
  channel: ChannelConfig,
): PlannedEffect[] {
  const effects: PlannedEffect[] = [];
  const motion = `${visual?.motionNotes ?? ''} ${visual?.cameraIntent ?? ''} ${scene.expectedMotion}`.toLowerCase();
  const camera = scene.cameraLanguage;
  const energy = scene.energy;
  const isImage = scene.requiredVisualType !== 'stock-video';

  // Camera-driven motion effects (one wins).
  let cameraEffect: PlannedEffect | undefined;
  if (camera === 'push-in') cameraEffect = { kind: 'zoom', params: { direction: 'in', zoom: 1.1 }, priority: 1, span: 1 };
  else if (camera === 'pull-out') cameraEffect = { kind: 'zoom', params: { direction: 'out', zoom: 0.9 }, priority: 1, span: 1 };
  else if (camera === 'pan' || camera === 'tracking') cameraEffect = { kind: 'pan', params: { direction: 'ltr' }, priority: 1, span: 1 };
  else if (camera === 'orbit') cameraEffect = { kind: 'pan', params: { arc: 360 }, priority: 1, span: 1 };
  else if (camera === 'slow-motion') cameraEffect = { kind: 'speed-ramp', params: { rate: 0.5 }, priority: 1, span: 1 };
  else if (camera === 'time-lapse') cameraEffect = { kind: 'speed-ramp', params: { rate: 4 }, priority: 1, span: 1 };
  else if (camera === 'handheld') cameraEffect = { kind: 'camera-shake', params: { intensity: 0.3 }, priority: 3, span: 0.25 };

  if (cameraEffect) effects.push(cameraEffect);

  // Static images default to Ken Burns when the channel allows it.
  if (isImage && !cameraEffect && channel.visual.kenBurns.enabled) {
    effects.push({ kind: 'ken-burns', params: { zoom: 1.08, direction: 'in', intensity: channel.visual.kenBurns.intensity }, priority: 0, span: 1 });
  }

  // Text-driven stylistic effects.
  if (motion.includes('parallax')) effects.push({ kind: 'parallax', params: { depth: 0.3 }, priority: 2, span: 1 });
  if (motion.includes('blur')) effects.push({ kind: 'blur', params: { radius: 4 }, priority: 2, span: 1 });
  if (motion.includes('glow')) effects.push({ kind: 'glow', params: { intensity: 0.4 }, priority: 2, span: 1 });
  if (motion.includes('vignette')) effects.push({ kind: 'vignette', params: { intensity: 0.35 }, priority: 2, span: 1 });
  if (motion.includes('mask')) effects.push({ kind: 'mask', params: { shape: 'custom' }, priority: 2, span: 1 });
  if (motion.includes('motion blur')) effects.push({ kind: 'motion-blur', params: { intensity: 0.4 }, priority: 2, span: 1 });
  if (motion.includes('speed ramp') || motion.includes('speed-ramp')) {
    effects.push({ kind: 'speed-ramp', params: { rate: 0.6 }, priority: 2, span: 1 });
  }

  // Style defaults.
  if (visual?.visualStyle === 'cinematic' || visual?.visualStyle === 'atmospheric') {
    effects.push({ kind: 'vignette', params: { intensity: 0.35 }, priority: 2, span: 1 });
  }

  // High-energy scenes get subtle motion blur.
  if (energy >= 0.75 && !motion.includes('motion blur')) {
    effects.push({ kind: 'motion-blur', params: { intensity: 0.3 }, priority: 2, span: 1 });
  }

  return effects;
}
