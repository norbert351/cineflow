import { visualDirectionOutputSchema, type VisualDirectionOutput, type VisualPlanningInput } from '@cineflow/shared';
import { reasonScene } from './visual-reasoning.js';
import { styleForScene } from './visual-style.js';
import { significantWords } from './words.js';

/**
 * Visual Director. Transforms a validated ScenePlan into a complete
 * VisualDirection: every scene receives a validated visual strategy with
 * reasoning, camera intent, visual style, motion notes, duration,
 * transition, asset queries, and graphic opportunities. The director
 * decides WHAT should be shown, never WHICH assets satisfy it. Pure and
 * synchronous, no providers.
 */

export interface PlanVisualDirectionResult {
  plan: VisualDirectionOutput;
  /** Consistency issues, empty when the plan is complete. */
  issues: string[];
}

export interface PlanVisualDirectionOptions {
  /** Optional directive-scene mapping check, on by default. */
  verifyCoverage?: boolean;
}

function round(value: number, digits = 2): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

/** Canonical asset queries for a scene, derived from subject and location. */
export function queriesForScene(scene: VisualPlanningInput['scenePlan']['scenes'][number]): string[] {
  const queries: string[] = [];
  const subject = significantWords(scene.primarySubject).join(' ') || scene.primarySubject;
  const location = significantWords(scene.location).join(' ') || scene.location;
  const action = significantWords(scene.action).join(' ');
  const secondary = significantWords(scene.secondarySubject).join(' ') || scene.secondarySubject;

  if (subject && location) queries.push(`${subject} ${location}`);
  if (subject && action) queries.push(`${subject} ${action}`);
  if (secondary) queries.push(`${secondary} ${location}`);

  const unique = [...new Set(queries.map((query) => query.toLowerCase()))].map(
    (lower) => queries.find((query) => query.toLowerCase() === lower) ?? lower,
  );
  return unique.filter((query) => query.length >= 3).slice(0, 3);
}

/** Graphic opportunities from the reasoning flags. */
export function graphicsForScene(
  scene: VisualPlanningInput['scenePlan']['scenes'][number],
  reasoning: ReturnType<typeof reasonScene>,
): string[] {
  const graphics: string[] = [];
  if (reasoning.mapOpportunity) graphics.push('map overlay');
  if (reasoning.diagramOpportunity) graphics.push('diagram');
  if (reasoning.infographicOpportunity) graphics.push('infographic callout');
  if (reasoning.animationOpportunity) graphics.push('animation slate');
  if (scene.graphicOpportunity) graphics.push('text overlay');
  return [...new Set(graphics)];
}

/** Run the visual planning stage. */
export function planVisualDirection(
  input: VisualPlanningInput,
  options: PlanVisualDirectionOptions = {},
): PlanVisualDirectionResult {
  const { scenePlan, creativeDirection, research, channel } = input;
  const timingByScene = new Map(scenePlan.timing.map((point) => [point.sceneId, point.durationSec]));
  const issues: string[] = [];

  const directives = scenePlan.scenes.map((scene) => {
    const reasoning = reasonScene(scene, creativeDirection, research);
    const style = styleForScene(scene, channel);
    const durationSec = timingByScene.get(scene.id) ?? scene.estimatedDurationSec;
    const cameraIntent = `${scene.cameraLanguage} with ${scene.expectedMotion}`;
    const composition = scene.composition;
    const motionNotes = composition
      ? `${scene.expectedMotion}, subject ${composition.subjectPlacement}, ${Math.round(composition.negativeSpace * 100)}% negative space`
      : `${scene.expectedMotion}, subject centered`;
    const queries = queriesForScene(scene);

    if (queries.length === 0) {
      issues.push(`scene ${scene.id} has no usable asset queries`);
    }

    return {
      sceneId: scene.id,
      narrationRef: scene.narrationRef,
      emotion: scene.emotion,
      camera: scene.cameraLanguage,
      cameraIntent,
      visualStyle: style,
      durationSec: round(durationSec),
      transition: scene.transitionStyle,
      assetQueries: queries,
      music: creativeDirection.musicDirection,
      ambient: [],
      reasoning,
      motionNotes,
      graphicOpportunities: graphicsForScene(scene, reasoning),
    };
  });

  if (options.verifyCoverage !== false && directives.length !== scenePlan.scenes.length) {
    issues.push(`expected ${scenePlan.scenes.length} directives, built ${directives.length}`);
  }

  const plan = visualDirectionOutputSchema.parse({
    schemaVersion: '1.0.0',
    scriptId: scenePlan.scriptId,
    directives,
    visualMemory: { assetUses: {}, maxUsesPerAsset: channel.visual.diversity.maxUsesPerAsset },
  });

  return { plan, issues };
}
