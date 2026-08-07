import type { EditDecision, EditDecisionType, TimelinePlan } from '@cineflow/shared';

/**
 * Edit decision primitives. The decision model is shared across every engine:
 * decision id, timeline region, decision type, reason, priority, confidence,
 * expected effect, dependencies, and a traceable source. Every decision the
 * Editing Director emits goes through this factory so the shape stays stable
 * and renderer-executable.
 */

export interface DecisionInput {
  type: EditDecisionType;
  regionId: string;
  sceneId?: string;
  reason: string;
  source: string;
  priority?: number;
  confidence?: number;
  expectedEffect: string;
  dependencies?: string[];
  params?: Record<string, string | number | boolean>;
}

export function createDecision(input: DecisionInput): EditDecision {
  return {
    decisionId: decisionIdFor(input.type, input.regionId, input.source),
    type: input.type,
    regionId: input.regionId,
    sceneId: input.sceneId,
    reason: input.reason,
    source: input.source,
    priority: input.priority ?? 0.5,
    confidence: input.confidence ?? 0.8,
    expectedEffect: input.expectedEffect,
    dependencies: input.dependencies ?? [],
    params: input.params ?? {},
  };
}

export function decisionIdFor(type: EditDecisionType, regionId: string, source: string): string {
  const slug = source.replace(/[^a-z0-9]+/gi, '-').replace(/^-+|-+$/g, '').toLowerCase();
  return `dec-${type}-${regionId}-${slug}`;
}

export function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

export interface SceneRegion {
  regionId: string;
  sceneId: string;
  startMs: number;
  endMs: number;
  durationMs: number;
  assetRefs: string[];
}

/** All scene regions of a timeline in playback order. */
export function sceneRegions(plan: TimelinePlan): SceneRegion[] {
  return plan.regions
    .filter((region) => region.kind === 'scene' && region.sceneId)
    .sort((a, b) => a.startMs - b.startMs)
    .map((region) => ({
      regionId: region.id,
      sceneId: region.sceneId ?? '',
      startMs: region.startMs,
      endMs: region.endMs,
      durationMs: region.endMs - region.startMs,
      assetRefs: region.assetRefs,
    }));
}

export function regionById(plan: TimelinePlan, regionId: string) {
  return plan.regions.find((region) => region.id === regionId);
}

export interface SceneBoundary {
  boundaryId: string;
  fromRegionId: string;
  fromSceneId: string;
  toRegionId: string;
  toSceneId: string;
  boundaryMs: number;
}

/** Consecutive scene pairs, in playback order. */
export function sceneBoundaries(plan: TimelinePlan): SceneBoundary[] {
  const scenes = sceneRegions(plan);
  const boundaries: SceneBoundary[] = [];
  for (let i = 1; i < scenes.length; i += 1) {
    const from = scenes[i - 1]!;
    const to = scenes[i]!;
    boundaries.push({
      boundaryId: `boundary-${from.sceneId}-to-${to.sceneId}`,
      fromRegionId: from.regionId,
      fromSceneId: from.sceneId,
      toRegionId: to.regionId,
      toSceneId: to.sceneId,
      boundaryMs: to.startMs,
    });
  }
  return boundaries;
}

/** Narration entries grouped by scene, in timeline order. */
export function narrationByScene(plan: TimelinePlan): Map<string, TimelinePlan['synchronization']['narration']> {
  const map = new Map<string, TimelinePlan['synchronization']['narration']>();
  for (const entry of plan.synchronization.narration) {
    const existing = map.get(entry.sceneId) ?? [];
    existing.push(entry);
    map.set(entry.sceneId, existing);
  }
  return map;
}

/** Total narration duration per scene in milliseconds. */
export function narrationMsPerScene(plan: TimelinePlan): Map<string, number> {
  const totals = new Map<string, number>();
  for (const entry of plan.synchronization.narration) {
    totals.set(entry.sceneId, (totals.get(entry.sceneId) ?? 0) + (entry.endMs - entry.startMs));
  }
  return totals;
}
