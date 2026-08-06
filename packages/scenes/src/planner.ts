import type { CreativeBlueprint, ScenePlan, SceneReview, SceneShot, ScriptReport } from '@cineflow/shared';
import { scenePlanSchema } from '@cineflow/shared';
import { generateScenes } from './generator.js';
import { buildStoryboard } from '@cineflow/storyboard';
import { checkContinuity } from '@cineflow/continuity';
import { attentionCurveFor } from '@cineflow/timing';
import { applySceneRevision, evaluateScenePlan } from '@cineflow/scene-review';

/**
 * Scene Planner. Converts a ScriptReport and CreativeBlueprint into a
 * complete ScenePlan: scenes, storyboard, continuity report, timing points,
 * and review metadata. Runs the generation pipeline, reviews the result,
 * and revises ONLY the affected scenes when quality falls below threshold.
 * The ScenePlan is the single source of truth for every downstream visual
 * system. The planner never touches media, editing, or rendering.
 */

export interface PlanScenesOptions {
  /** Review pass threshold 0..1, default 0.7. */
  threshold?: number;
  /** Max revision passes, default 3. */
  maxRevisions?: number;
  /** Reading speed for duration estimates, default 150 wpm. */
  readingSpeedWpm?: number;
}

export interface PlanScenesResult {
  plan: ScenePlan;
  review: SceneReview;
  revisions: number;
}

/** Run the full scene planning pipeline from script and blueprint. */
export function planScenes(script: ScriptReport, blueprint: CreativeBlueprint, options: PlanScenesOptions = {}): PlanScenesResult {
  const threshold = options.threshold ?? 0.7;
  const maxRevisions = options.maxRevisions ?? 3;
  const readingSpeedWpm = options.readingSpeedWpm ?? 150;

  let scenes = generateScenes({ script, blueprint, readingSpeedWpm });
  let plan = assemble(script, scenes);
  let review = evaluateScenePlan(plan, { threshold });
  let revisions = 0;

  while (!review.passed && revisions < maxRevisions) {
    scenes = applySceneRevision(plan, review);
    plan = assemble(script, scenes);
    review = evaluateScenePlan(plan, { threshold });
    revisions += 1;
  }

  return {
    plan,
    review: { ...review, revision: revisions },
    revisions,
  };
}

/** Assemble the full ScenePlan from generated scenes. */
export function assemble(script: ScriptReport, scenes: readonly SceneShot[]): ScenePlan {
  const storyboard = buildStoryboard(scenes);
  const continuity = checkContinuity(scenes);
  const timing = scenes.map((scene) => ({
    sceneId: scene.id,
    durationSec: scene.estimatedDurationSec,
    attentionCurve: attentionCurveFor(scene.energy, scene.revealStage),
  }));

  const totalDurationSec = round(scenes.reduce((sum, scene) => sum + scene.estimatedDurationSec, 0));
  const sceneConfidence = round(scenes.reduce((sum, scene) => sum + scene.sceneConfidence, 0) / Math.max(scenes.length, 1));

  return scenePlanSchema.parse({
    schemaVersion: '1.0.0',
    scriptId: script.topic,
    scenes: scenes.map((scene) => ({ ...scene })),
    storyboard,
    continuity,
    timing,
    totalDurationSec,
    sceneConfidence,
  });
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}
