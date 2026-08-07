import type { TimelineIssue, TimelinePlan } from '@cineflow/shared';
import { detectTimelineIssues, validationReportFor } from './validate.js';

/**
 * Timeline revision. When quality falls below threshold, revises only the
 * affected timeline regions: re-times overlaps and out-of-bounds items,
 * closes transition gaps, reorders conflicting layers, reassigns bad tracks,
 * and normalizes duration mismatches. Scenes and regions without issues are
 * never touched, and the plan is never rebuilt from scratch.
 */

export type RevisionActionName =
  | 're-time'
  | 'shift-caption'
  | 'fill-gap'
  | 'normalize-duration'
  | 'reorder-layers'
  | 'reassign-track'
  | 'request-assets'
  | 're-sync';

export interface RevisionAction {
  regionId?: string;
  sceneId?: string;
  trackId?: string;
  action: RevisionActionName;
  detail: string;
}

export interface RevisionResult {
  plan: TimelinePlan;
  actions: RevisionAction[];
  affectedRegionIds: string[];
}

export function reviseTimeline(plan: TimelinePlan): RevisionResult {
  const clone = JSON.parse(JSON.stringify(plan)) as TimelinePlan;
  const actions: RevisionAction[] = [];
  const issues = detectTimelineIssues(clone);

  const regionBySceneId = new Map(clone.regions.filter((region) => region.kind === 'scene' && region.sceneId).map((region) => [region.sceneId ?? '', region]));
  const regionById = new Map(clone.regions.map((region) => [region.id, region]));

  for (const issue of issues) {
    const touched = trackAction(actions, issue);
    switch (issue.type) {
      case 'overlap': {
        // Shift the later duplicate cue forward, keeping it inside the scene.
        const cue = clone.cuePoints.find((entry) => entry.id === issue.refId);
        const region = issue.sceneId ? regionBySceneId.get(issue.sceneId) : undefined;
        if (cue && region) {
          cue.atMs = Math.min(region.endMs - 1, cue.atMs + 200);
          actions.push({ regionId: issue.regionId, sceneId: issue.sceneId, action: 're-time', detail: `cue ${cue.id} shifted +200ms` });
        }
        break;
      }
      case 'caption-conflict': {
        // Push the later caption after the previous one.
        const caption = clone.captions.entries.find((entry) => entry.id === issue.refId);
        const region = issue.sceneId ? regionBySceneId.get(issue.sceneId) : undefined;
        if (caption && region) {
          const previous = clone.captions.entries
            .filter((entry) => entry.id !== caption.id && entry.startMs < caption.startMs)
            .sort((a, b) => b.startMs - a.startMs)[0];
          const newStart = previous ? previous.endMs + 50 : caption.startMs;
          caption.startMs = Math.min(region.endMs - 1, newStart);
          caption.endMs = Math.max(caption.startMs + 50, Math.min(region.endMs, caption.endMs));
          actions.push({ regionId: issue.regionId, sceneId: issue.sceneId, action: 'shift-caption', detail: `caption ${caption.id} re-timed` });
        }
        break;
      }
      case 'transition-gap': {
        // Extend the previous scene region to close the uncovered gap.
        const nextRegion = issue.refId ? regionById.get(issue.refId) : undefined;
        const previous = nextRegion ? clone.regions.filter((region) => region.kind === 'scene' && region.endMs <= nextRegion.startMs).sort((a, b) => b.endMs - a.endMs)[0] : undefined;
        if (previous && nextRegion) {
          previous.endMs = nextRegion.startMs;
          actions.push({ regionId: previous.id, sceneId: previous.sceneId, action: 'fill-gap', detail: `scene ${previous.sceneId} extended to cover the gap` });
        }
        break;
      }
      case 'duration-mismatch': {
        const lastEnd = clone.regions.reduce((max, region) => Math.max(max, region.endMs), 0);
        clone.metadata.durationMs = lastEnd;
        actions.push({ action: 'normalize-duration', detail: `duration normalized to ${lastEnd}ms` });
        break;
      }
      case 'layer-conflict': {
        const layer = clone.layers.find((entry) => entry.id === issue.refId);
        if (layer) {
          layer.priority += 1;
          actions.push({ trackId: issue.trackId, action: 'reorder-layers', detail: `layer ${layer.id} priority bumped` });
        }
        break;
      }
      case 'track-conflict': {
        const layer = clone.layers.find((entry) => entry.id === issue.refId);
        if (layer) {
          const fallback = clone.tracks.find((track) => track.kind === layer.kind);
          if (fallback) {
            layer.trackId = fallback.id;
            actions.push({ trackId: issue.trackId, action: 'reassign-track', detail: `layer ${layer.id} moved to ${fallback.id}` });
          }
        }
        break;
      }
      case 'timing-conflict': {
        // Clamp narration/effect/cue/graphic back inside its scene.
        const region = issue.sceneId ? regionBySceneId.get(issue.sceneId) : undefined;
        if (region) {
          const narration = clone.synchronization.narration.find((entry) => entry.sentenceId === issue.refId);
          const effect = clone.effects.find((entry) => entry.id === issue.refId);
          const cue = clone.cuePoints.find((entry) => entry.id === issue.refId);
          const graphic = clone.graphics.entries.find((entry) => entry.id === issue.refId);
          if (cue) {
            cue.atMs = Math.max(region.startMs, cue.atMs);
            cue.durationMs = Math.min(cue.durationMs, Math.max(0, region.endMs - cue.atMs));
            actions.push({ regionId: issue.regionId, sceneId: issue.sceneId, action: 're-time', detail: `${cue.id} clamped to scene bounds` });
          } else if (narration || effect || graphic) {
            const item = (narration ?? effect ?? graphic)!;
            item.startMs = Math.max(region.startMs, item.startMs);
            item.endMs = Math.min(region.endMs, item.endMs);
            if (item.endMs <= item.startMs) item.endMs = Math.min(region.endMs, item.startMs + 200);
            actions.push({ regionId: issue.regionId, sceneId: issue.sceneId, action: 're-time', detail: `${issue.refId} clamped to scene bounds` });
          }
        }
        break;
      }
      case 'missing-asset': {
        actions.push({ regionId: issue.regionId, sceneId: issue.sceneId, action: 'request-assets', detail: `scene ${issue.sceneId} needs asset re-collection` });
        break;
      }
      case 'dead-air': {
        actions.push({ regionId: issue.regionId, sceneId: issue.sceneId, action: 're-sync', detail: `dead air in ${issue.sceneId} needs narration re-sync` });
        break;
      }
      default:
        break;
    }
    if (!touched) {
      // Ensure every issue region is reported even when no structural change applied.
      if (issue.regionId && !actions.some((action) => action.regionId === issue.regionId)) {
        actions.push({ regionId: issue.regionId, sceneId: issue.sceneId, action: 're-time', detail: issue.detail });
      }
    }
  }

  clone.validation = validationReportFor(clone);
  const affectedRegionIds = [...new Set(actions.map((action) => action.regionId).filter((id): id is string => id !== undefined))];
  return { plan: clone, actions, affectedRegionIds };
}

function trackAction(actions: RevisionAction[], issue: TimelineIssue): boolean {
  return actions.some((action) => action.regionId === issue.regionId && action.sceneId === issue.sceneId);
}

// Re-exported so downstream packages can validate the revised plan too.
export { validationReportFor };
