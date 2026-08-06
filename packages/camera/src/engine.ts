import type { CameraLanguage, SceneShot } from '@cineflow/shared';

/**
 * Camera language engine. The Scene Planner chooses cinematic intent only:
 * wide shots for scale, close-ups for emotion, push-ins for reveals,
 * handheld for tension. Intent is chosen from narrative purpose and
 * emotion, never randomly.
 */

const SCALE_LANGUAGES: CameraLanguage[] = ['wide-shot', 'extreme-wide', 'medium-shot', 'close-up', 'macro'];
const MOTION_LANGUAGES: CameraLanguage[] = ['drone', 'tracking', 'push-in', 'pull-out', 'orbit', 'pan', 'tilt'];
const EFFECT_LANGUAGES: CameraLanguage[] = ['slow-motion', 'time-lapse'];
const SUBJECTIVE_LANGUAGES: CameraLanguage[] = ['pov', 'handheld', 'static'];

export interface CameraDecisionContext {
  /** Narrative purpose drives the choice. */
  purpose: string;
  /** Emotion shifts the choice. */
  emotion: string;
  /** Reveal stage: reveals favor push-ins. */
  revealStage?: string;
  /** Energy 0..1: tension favors handheld. */
  energy?: number;
  /** Visual type: maps and diagrams favor static. */
  visualType?: string;
  /** Subjects seen in the preceding scenes, for variety. */
  previousLanguages?: readonly CameraLanguage[];
}

/** Choose the camera language for one scene. */
export function chooseCamera(context: CameraDecisionContext): CameraLanguage {
  const purpose = context.purpose.toLowerCase();
  const emotion = context.emotion.toLowerCase();
  const revealStage = context.revealStage?.toLowerCase() ?? '';
  const energy = context.energy ?? 0.5;
  const visualType = context.visualType?.toLowerCase() ?? '';
  const previous = new Set(context.previousLanguages ?? []);

  // static for flat graphic media
  if (visualType === 'map' || visualType === 'diagram' || visualType === 'motion-graphics') {
    return 'static';
  }

  // reveal beats push in
  if (revealStage === 'climax' || revealStage === 'payoff') return 'push-in';

  // emotional beats get close
  if (purpose.includes('emotion') || purpose.includes('feel') || emotion === 'empathy' || emotion === 'reflection') {
    return pickUnused('close-up', previous, SCALE_LANGUAGES);
  }

  // establishing scale
  if (purpose.includes('scale') || purpose.includes('establish') || purpose.includes('location')) {
    return pickUnused('wide-shot', previous, SCALE_LANGUAGES);
  }

  // tension
  if (emotion === 'tension' || emotion === 'escalation' || energy > 0.8) {
    return pickUnused('handheld', previous, SUBJECTIVE_LANGUAGES);
  }

  // curiosity: orbit and tracking invite exploration
  if (emotion === 'curiosity' || emotion === 'mystery') {
    return pickUnused('orbit', previous, MOTION_LANGUAGES);
  }

  // wonder: slow pulls reveal grandeur
  if (emotion === 'wonder' || emotion === 'awe') {
    return pickUnused('pull-out', previous, MOTION_LANGUAGES);
  }

  // duration reveal: time lapse for historical spans
  if (purpose.includes('historical') || purpose.includes('time passes')) {
    return pickUnused('time-lapse', previous, EFFECT_LANGUAGES);
  }

  return pickUnused('medium-shot', previous, SCALE_LANGUAGES);
}

/** Use the preferred language if fresh; otherwise fall back to an unused one. */
function pickUnused(preferred: CameraLanguage, used: ReadonlySet<CameraLanguage>, pool: readonly CameraLanguage[]): CameraLanguage {
  if (!used.has(preferred)) return preferred;
  const fresh = pool.find((lang) => !used.has(lang));
  if (fresh) return fresh;
  return preferred;
}

/** Count distinct languages in a scene list (for camera diversity review). */
export function cameraDiversity(scenes: readonly Pick<SceneShot, 'cameraLanguage'>[]): number {
  const distinct = new Set(scenes.map((s) => s.cameraLanguage));
  return distinct.size;
}
