import type { TimelineIssue, TimelinePlan } from '@cineflow/shared';

/**
 * Timeline validation. Detects overlaps, missing assets, dead air, timing
 * conflicts, track conflicts, caption conflicts, layer conflicts, duration
 * mismatches, and transition gaps across the assembled TimelinePlan.
 */

/** Narration gaps longer than this inside a scene are dead air. */
export const DEAD_AIR_THRESHOLD_MS = 1200;
/** Tolerance for scene-boundary gaps before a transition is flagged. */
export const TRANSITION_GAP_TOLERANCE_MS = 50;

export function detectTimelineIssues(plan: TimelinePlan): TimelineIssue[] {
  const issues: TimelineIssue[] = [];
  const frameMs = 1000 / plan.metadata.fps;

  const sceneRegions = plan.regions
    .filter((region) => region.kind === 'scene')
    .sort((a, b) => a.startMs - b.startMs);
  const regionBySceneId = new Map(sceneRegions.map((region) => [region.sceneId ?? '', region]));
  const trackIds = new Set(plan.tracks.map((track) => track.id));

  // Missing assets: a scene region with no asset refs.
  for (const region of sceneRegions) {
    if (region.assetRefs.length === 0) {
      issues.push({
        type: 'missing-asset',
        severity: 'high',
        detail: `scene ${region.sceneId} has no selected assets`,
        sceneId: region.sceneId,
        regionId: region.id,
        refId: region.id,
      });
    }
  }

  // Overlaps: cues of the same kind double-booked in the same scene.
  for (const cue of plan.cuePoints) {
    const conflict = plan.cuePoints.find(
      (other) =>
        other.id !== cue.id &&
        other.sceneId === cue.sceneId &&
        other.kind === cue.kind &&
        rangesIntersect(cue.atMs, cue.atMs + cue.durationMs, other.atMs, other.atMs + other.durationMs),
    );
    if (conflict) {
      issues.push({
        type: 'overlap',
        severity: 'low',
        detail: `cue ${cue.id} overlaps ${conflict.id} (${cue.kind})`,
        sceneId: cue.sceneId,
        regionId: regionBySceneId.get(cue.sceneId)?.id,
        refId: cue.id,
        startMs: cue.atMs,
        endMs: cue.atMs + cue.durationMs,
      });
    }
  }

  // Caption conflicts: overlapping captions or captions outside their scene.
  const captions = [...plan.captions.entries].sort((a, b) => a.startMs - b.startMs);
  for (let i = 0; i < captions.length; i += 1) {
    const caption = captions[i]!;
    const region = regionBySceneId.get(caption.sceneId);
    if (region && (caption.startMs < region.startMs - frameMs || caption.endMs > region.endMs + frameMs)) {
      issues.push({
        type: 'caption-conflict',
        severity: 'low',
        detail: `caption ${caption.id} falls outside scene ${caption.sceneId}`,
        sceneId: caption.sceneId,
        regionId: region.id,
        refId: caption.id,
        startMs: caption.startMs,
        endMs: caption.endMs,
      });
    }
    for (let j = i + 1; j < captions.length; j += 1) {
      const other = captions[j]!;
      if (other.startMs >= caption.endMs) break;
      if (other.sceneId === caption.sceneId || rangesIntersect(caption.startMs, caption.endMs, other.startMs, other.endMs)) {
        issues.push({
          type: 'caption-conflict',
          severity: 'low',
          detail: `caption ${caption.id} overlaps ${other.id}`,
          sceneId: caption.sceneId,
          regionId: regionBySceneId.get(caption.sceneId)?.id,
          refId: caption.id,
          startMs: caption.startMs,
          endMs: caption.endMs,
        });
      }
    }
  }

  // Dead air: narration gaps inside a scene beyond the threshold.
  const narrationByScene = new Map<string, TimelinePlan['synchronization']['narration']>();
  for (const entry of plan.synchronization.narration) {
    const list = narrationByScene.get(entry.sceneId) ?? [];
    list.push(entry);
    narrationByScene.set(entry.sceneId, list);
  }
  for (const [sceneId, entries] of narrationByScene) {
    const sorted = [...entries].sort((a, b) => a.startMs - b.startMs);
    for (let i = 1; i < sorted.length; i += 1) {
      const gap = sorted[i]!.startMs - sorted[i - 1]!.endMs;
      if (gap > DEAD_AIR_THRESHOLD_MS) {
        issues.push({
          type: 'dead-air',
          severity: 'medium',
          detail: `${gap}ms of dead air between sentences in scene ${sceneId}`,
          sceneId,
          regionId: regionBySceneId.get(sceneId)?.id,
          refId: sorted[i]!.sentenceId,
          startMs: sorted[i - 1]!.endMs,
          endMs: sorted[i]!.startMs,
        });
      }
    }
  }

  // Timing conflicts: sync, effects, cues, and graphics outside their scene.
  for (const entry of plan.synchronization.narration) {
    const region = regionBySceneId.get(entry.sceneId);
    if (region && (entry.startMs < region.startMs - frameMs || entry.endMs > region.endMs + frameMs)) {
      issues.push({
        type: 'timing-conflict',
        severity: 'medium',
        detail: `narration ${entry.sentenceId} out of scene bounds`,
        sceneId: entry.sceneId,
        regionId: region.id,
        refId: entry.sentenceId,
        startMs: entry.startMs,
        endMs: entry.endMs,
      });
    }
  }
  for (const effect of plan.effects) {
    const region = regionBySceneId.get(effect.sceneId);
    if (region && (effect.startMs < region.startMs - frameMs || effect.endMs > region.endMs + frameMs)) {
      issues.push({
        type: 'timing-conflict',
        severity: 'medium',
        detail: `effect ${effect.id} out of scene bounds`,
        sceneId: effect.sceneId,
        regionId: region.id,
        refId: effect.id,
        startMs: effect.startMs,
        endMs: effect.endMs,
      });
    }
  }
  for (const cue of plan.cuePoints) {
    const region = regionBySceneId.get(cue.sceneId);
    if (region && (cue.atMs < region.startMs - frameMs || cue.atMs + cue.durationMs > region.endMs + frameMs)) {
      issues.push({
        type: 'timing-conflict',
        severity: 'medium',
        detail: `cue ${cue.id} out of scene bounds`,
        sceneId: cue.sceneId,
        regionId: region.id,
        refId: cue.id,
        startMs: cue.atMs,
        endMs: cue.atMs + cue.durationMs,
      });
    }
  }
  for (const entry of plan.graphics.entries) {
    const region = regionBySceneId.get(entry.sceneId);
    if (region && (entry.startMs < region.startMs - frameMs || entry.endMs > region.endMs + frameMs)) {
      issues.push({
        type: 'timing-conflict',
        severity: 'medium',
        detail: `graphic ${entry.id} out of scene bounds`,
        sceneId: entry.sceneId,
        regionId: region.id,
        refId: entry.id,
        startMs: entry.startMs,
        endMs: entry.endMs,
      });
    }
  }

  // Track conflicts: layers referencing unknown tracks.
  for (const layer of plan.layers) {
    if (!trackIds.has(layer.trackId)) {
      issues.push({
        type: 'track-conflict',
        severity: 'low',
        detail: `layer ${layer.id} references unknown track ${layer.trackId}`,
        trackId: layer.trackId,
        refId: layer.id,
      });
    }
  }

  // Layer conflicts: same-track layers overlapping with equal priority.
  for (let i = 0; i < plan.layers.length; i += 1) {
    for (let j = i + 1; j < plan.layers.length; j += 1) {
      const a = plan.layers[i]!;
      const b = plan.layers[j]!;
      if (a.trackId === b.trackId && a.priority === b.priority && rangesIntersect(a.startMs, a.endMs, b.startMs, b.endMs)) {
        issues.push({
          type: 'layer-conflict',
          severity: 'low',
          detail: `layers ${a.id} and ${b.id} overlap on ${a.trackId} with equal priority`,
          trackId: a.trackId,
          refId: a.id,
          startMs: a.startMs,
          endMs: a.endMs,
        });
      }
    }
  }

  // Transition gaps: scene boundaries with uncovered space.
  for (let i = 1; i < sceneRegions.length; i += 1) {
    const prev = sceneRegions[i - 1]!;
    const next = sceneRegions[i]!;
    const gap = next.startMs - prev.endMs;
    if (gap > TRANSITION_GAP_TOLERANCE_MS) {
      const covered = plan.regions.some(
        (region) =>
          (region.kind === 'gap' || region.kind === 'silence') &&
          region.startMs <= prev.endMs + TRANSITION_GAP_TOLERANCE_MS &&
          region.endMs >= next.startMs - TRANSITION_GAP_TOLERANCE_MS,
      );
      if (!covered) {
        issues.push({
          type: 'transition-gap',
          severity: 'medium',
          detail: `${gap}ms uncovered gap between ${prev.sceneId} and ${next.sceneId}`,
          sceneId: next.sceneId,
          regionId: next.id,
          refId: next.id,
          startMs: prev.endMs,
          endMs: next.startMs,
        });
      }
    }
  }

  // Duration mismatch: metadata duration vs the longest region end.
  const lastEnd = plan.regions.reduce((max, region) => Math.max(max, region.endMs), 0);
  if (Math.abs(plan.metadata.durationMs - lastEnd) > frameMs) {
    issues.push({
      type: 'duration-mismatch',
      severity: 'high',
      detail: `metadata duration ${plan.metadata.durationMs}ms does not match timeline end ${lastEnd}ms`,
      startMs: lastEnd,
      endMs: plan.metadata.durationMs,
    });
  }

  return dedupe(issues);
}

export function validationReportFor(plan: TimelinePlan): { passed: boolean; issues: TimelineIssue[] } {
  const issues = detectTimelineIssues(plan);
  return { passed: issues.length === 0, issues };
}

function rangesIntersect(aStart: number, aEnd: number, bStart: number, bEnd: number): boolean {
  return aStart < bEnd && bStart < aEnd;
}

function dedupe(issues: TimelineIssue[]): TimelineIssue[] {
  const seen = new Set<string>();
  return issues.filter((issue) => {
    const key = `${issue.type}:${issue.refId ?? ''}:${issue.startMs ?? ''}:${issue.endMs ?? ''}:${issue.detail}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
