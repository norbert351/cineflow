import { timelinePlanSchema, type TimelinePlan } from '@cineflow/shared';

/**
 * Timeline serialization. The TimelinePlan is immutable after approval, so
 * round-trips must be lossless and validated: serialize writes versioned JSON
 * and deserialize re-validates against the shared contract before anything
 * downstream may consume the plan.
 */

export function serializeTimelinePlan(plan: TimelinePlan): string {
  return JSON.stringify(plan, null, 2);
}

export function deserializeTimelinePlan(json: string): TimelinePlan {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    throw new Error('invalid timeline plan JSON');
  }
  const result = timelinePlanSchema.safeParse(parsed);
  if (!result.success) {
    throw new Error(`timeline plan failed contract validation: ${result.error.issues.map((issue) => issue.message).join('; ')}`);
  }
  return result.data;
}

export function isTimelinePlan(value: unknown): value is TimelinePlan {
  return timelinePlanSchema.safeParse(value).success;
}

/** Deep clone via JSON round-trip (the plan is a plain JSON structure). */
export function cloneTimelinePlan(plan: TimelinePlan): TimelinePlan {
  return JSON.parse(JSON.stringify(plan)) as TimelinePlan;
}
