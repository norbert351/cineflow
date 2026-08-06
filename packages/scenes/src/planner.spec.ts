import { describe, expect, it } from 'vitest';
import { creativeBlueprintSchema, scenePlanSchema } from '@cineflow/shared';
import { assemble, planScenes } from './planner.js';
import { SCRIPT, generateScenes, makeBlueprint } from './generator.spec.js';

describe('assemble', () => {
  it('builds a schema-valid ScenePlan with all sections', () => {
    const plan = assemble(SCRIPT, generateScenes({ script: SCRIPT, blueprint: makeBlueprint() }));
    expect(scenePlanSchema.safeParse(plan).success).toBe(true);
    expect(plan.scenes.length).toBeGreaterThan(0);
    expect(plan.storyboard.length).toBe(plan.scenes.length);
    expect(plan.continuity).toBeDefined();
    expect(plan.timing.length).toBe(plan.scenes.length);
  });
});

describe('planScenes', () => {
  it('produces a complete schema-valid ScenePlan', () => {
    const blueprint = makeBlueprint();
    expect(creativeBlueprintSchema.safeParse(blueprint).success).toBe(true);
    const result = planScenes(SCRIPT, blueprint);
    expect(scenePlanSchema.safeParse(result.plan).success).toBe(true);
    expect(result.plan.scenes.length).toBeGreaterThan(0);
    expect(result.plan.storyboard.length).toBe(result.plan.scenes.length);
    expect(result.plan.timing.length).toBe(result.plan.scenes.length);
    expect(result.plan.totalDurationSec).toBeGreaterThan(0);
  });

  it('keeps scene ids unique and stable', () => {
    const result = planScenes(SCRIPT, makeBlueprint());
    const ids = result.plan.scenes.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('sums durations to the total', () => {
    const result = planScenes(SCRIPT, makeBlueprint());
    const sum = result.plan.scenes.reduce((a, s) => a + s.estimatedDurationSec, 0);
    expect(result.plan.totalDurationSec).toBe(sum);
  });

  it('records the review and revision count', () => {
    const result = planScenes(SCRIPT, makeBlueprint());
    expect(result.review.schemaVersion).toBe('1.0.0');
    expect(result.review.scores.overall).toBeGreaterThan(0);
    expect(result.revisions).toBeGreaterThanOrEqual(0);
    expect(result.review.revision).toBe(result.revisions);
  });

  it('never exceeds maxRevisions', () => {
    const result = planScenes(SCRIPT, makeBlueprint(), { maxRevisions: 2, threshold: 0.99 });
    expect(result.revisions).toBeLessThanOrEqual(2);
  });

  it('honors the review threshold', () => {
    const lenient = planScenes(SCRIPT, makeBlueprint(), { threshold: 0.1 });
    expect(lenient.review.passed).toBe(true);
    expect(lenient.revisions).toBe(0);
  });
});
