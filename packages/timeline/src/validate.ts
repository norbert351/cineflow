import { timelinePlanSchema, type TimelinePlan } from '@cineflow/shared';

/**
 * Structural validation for the TimelinePlan. Conflict detection (overlaps,
 * dead air, transitions gaps, ...) lives in @cineflow/timeline-review; this
 * module only asserts contract shape and reference integrity so the builder
 * fails fast on structurally broken plans.
 */

export function assertValidTimelinePlan(value: unknown): TimelinePlan {
  const result = timelinePlanSchema.safeParse(value);
  if (!result.success) {
    throw new Error(`timeline plan failed contract validation: ${result.error.issues.map((issue) => issue.message).join('; ')}`);
  }
  return result.data;
}

export interface StructuralIssue {
  detail: string;
  refId?: string;
}

/**
 * Checks reference integrity: every layer track, every scene reference, and
 * the metadata duration. Returns human-readable issues; an empty array means
 * the plan is structurally sound.
 */
export function structuralIssues(plan: TimelinePlan): StructuralIssue[] {
  const issues: StructuralIssue[] = [];
  const trackIds = new Set(plan.tracks.map((track) => track.id));
  const sceneIds = new Set(plan.regions.filter((region) => region.kind === 'scene' && region.sceneId).map((region) => region.sceneId));

  for (const layer of plan.layers) {
    if (!trackIds.has(layer.trackId)) {
      issues.push({ detail: `layer ${layer.id} references unknown track ${layer.trackId}`, refId: layer.id });
    }
  }
  for (const cue of plan.cuePoints) {
    if (!sceneIds.has(cue.sceneId)) {
      issues.push({ detail: `cue ${cue.id} references unknown scene ${cue.sceneId}`, refId: cue.id });
    }
  }
  for (const effect of plan.effects) {
    if (!sceneIds.has(effect.sceneId)) {
      issues.push({ detail: `effect ${effect.id} references unknown scene ${effect.sceneId}`, refId: effect.id });
    }
  }
  for (const caption of plan.captions.entries) {
    if (!sceneIds.has(caption.sceneId)) {
      issues.push({ detail: `caption ${caption.id} references unknown scene ${caption.sceneId}`, refId: caption.id });
    }
  }
  for (const entry of plan.synchronization.narration) {
    if (!sceneIds.has(entry.sceneId)) {
      issues.push({ detail: `narration ${entry.sentenceId} references unknown scene ${entry.sceneId}`, refId: entry.sentenceId });
    }
  }
  for (const region of plan.regions) {
    if (region.endMs > plan.metadata.durationMs) {
      issues.push({ detail: `region ${region.id} ends beyond metadata duration`, refId: region.id });
    }
  }
  return issues;
}
