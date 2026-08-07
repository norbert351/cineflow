import type { EffectKind, MotionDecision, MotionMap, TimelinePlan } from '@cineflow/shared';
import { clamp01, sceneRegions } from '@cineflow/edit-decisions';

/**
 * Motion Director. Creates subtle motion only where it has a reason: image
 * holds get life, camera language is respected, and identical animation
 * patterns and constant zooming are broken up. Motion is scheduled, never
 * executed — the renderer interprets the structured motion map.
 */

const MOTION_EFFECTS: EffectKind[] = ['zoom', 'pan', 'ken-burns', 'parallax', 'camera-shake', 'motion-blur', 'speed-ramp', 'vignette', 'glow', 'blur', 'mask'];

const CAMERA_GROUNDED: Record<EffectKind, EffectKind> = {
  zoom: 'zoom',
  pan: 'pan',
  'ken-burns': 'ken-burns',
  parallax: 'parallax',
  'camera-shake': 'camera-shake',
  'motion-blur': 'motion-blur',
  'speed-ramp': 'speed-ramp',
  vignette: 'vignette',
  glow: 'glow',
  blur: 'blur',
  mask: 'mask',
};

export const MAX_EFFECTS_PER_SCENE = 2;
export const MAX_CONSECUTIVE_SAME_KIND = 2;

export function directMotion(plan: TimelinePlan): MotionMap {
  const scenes = sceneRegions(plan);
  const effectsByScene = new Map<string, TimelinePlan['effects']>();
  for (const effect of plan.effects) {
    const existing = effectsByScene.get(effect.sceneId) ?? [];
    existing.push(effect);
    effectsByScene.set(effect.sceneId, existing);
  }

  const entries: MotionDecision[] = [];
  const recentKinds: EffectKind[] = [];

  for (const scene of scenes) {
    const scheduled = (effectsByScene.get(scene.sceneId) ?? []).sort((a, b) => b.priority - a.priority);

    if (scheduled.length === 0 && isImageHold(plan, scene.sceneId)) {
      entries.push(
        motionFor(scene, 'ken-burns', 'image hold needs subtle life', 0.3, { zoom: 1.08, direction: 'in' }),
      );
      recentKinds.push('ken-burns');
      continue;
    }

    if (scheduled.length === 0) {
      // No motion needed: video footage carries its own motion.
      continue;
    }

    // Enforce effect discipline: at most two scheduled effects per scene.
    const kept = scheduled.slice(0, MAX_EFFECTS_PER_SCENE);
    for (const effect of kept) {
      const kind = CAMERA_GROUNDED[effect.kind];
      const consecutive = countTrailing(recentKinds, kind);
      if (consecutive >= MAX_CONSECUTIVE_SAME_KIND) {
        const alternate = alternateFor(kind);
        entries.push(
          motionFor(
            scene,
            alternate,
            `breaks ${consecutive + 1} consecutive ${kind} shots (pattern variety)`,
            0.35,
            { replaces: kind },
          ),
        );
        recentKinds.push(alternate);
        continue;
      }
      entries.push(
        motionFor(scene, kind, effectReason(effect.kind), clamp01(0.2 + effect.priority * 0.5), effect.params),
      );
      recentKinds.push(kind);
    }
  }

  return { entries };
}

function motionFor(
  scene: { regionId: string; sceneId: string; startMs: number; endMs: number },
  kind: EffectKind,
  reason: string,
  intensity: number,
  params: Record<string, string | number | boolean>,
): MotionDecision {
  return {
    motionId: `motion-${scene.sceneId}-${kind}`,
    regionId: scene.regionId,
    sceneId: scene.sceneId,
    kind,
    startMs: scene.startMs,
    endMs: scene.endMs,
    intensity,
    reason,
    confidence: 0.8,
    params,
  };
}

function isImageHold(plan: TimelinePlan, sceneId: string): boolean {
  return plan.regions.some((region) => region.sceneId === sceneId && region.kind === 'hold');
}

function effectReason(kind: EffectKind): string {
  const reasons: Record<EffectKind, string> = {
    zoom: 'camera language calls for a push',
    pan: 'camera language calls for a lateral move',
    'ken-burns': 'subtle scale change for the static frame',
    parallax: 'layered depth sells the space',
    'camera-shake': 'handheld energy supports the beat',
    'motion-blur': 'speed emphasis on the moving frame',
    'speed-ramp': 'time manipulation serves the pacing',
    vignette: 'focuses the eye on the subject',
    glow: 'soft light accents the emotional beat',
    blur: 'depth separation for the foreground',
    mask: 'reveal structure for the composite',
  };
  return reasons[kind] ?? 'scheduled motion with a documented reason';
}

function alternateFor(kind: EffectKind): EffectKind {
  if (kind === 'zoom' || kind === 'ken-burns') return 'pan';
  if (kind === 'pan') return 'parallax';
  return 'ken-burns';
}

function countTrailing(kinds: EffectKind[], kind: EffectKind): number {
  let count = 0;
  for (let i = kinds.length - 1; i >= 0; i -= 1) {
    if (kinds[i] === kind) count += 1;
    else break;
  }
  return count;
}

export { MOTION_EFFECTS };
