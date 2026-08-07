import type { TimelineIssue, TimelinePlan, TimelineReview, TimelineScores } from '@cineflow/shared';
import { detectTimelineIssues } from './validate.js';

/**
 * Timeline quality review. Evaluates synchronization, continuity, timeline
 * efficiency, caption timing, graphic timing, visual rhythm, audio rhythm,
 * scene pacing, and completeness, then produces the overall confidence and
 * the regions a revision must touch.
 */

export interface ReviewOptions {
  passThreshold?: number;
  revision?: number;
}

export const DEFAULT_PASS_THRESHOLD = 0.8;

/** Scenes longer than this multiple of the mean count against pacing. */
export const EXTREME_SCENE_MULTIPLE = 2.5;

export function scoreTimeline(plan: TimelinePlan, options: ReviewOptions = {}): TimelineReview {
  const passThreshold = options.passThreshold ?? DEFAULT_PASS_THRESHOLD;
  const revision = options.revision ?? 0;
  const issues = detectTimelineIssues(plan);

  const sceneRegions = plan.regions.filter((region) => region.kind === 'scene');
  const sceneCount = Math.max(1, sceneRegions.length);
  const narrationCount = plan.synchronization.narration.length;
  const captionCount = plan.captions.entries.length;
  const graphicsCount = plan.graphics.entries.length;

  const countByType = new Map<string, number>();
  for (const issue of issues) {
    countByType.set(issue.type, (countByType.get(issue.type) ?? 0) + 1);
  }

  const synchronization = clamp01(1 - (countByType.get('dead-air') ?? 0) / Math.max(1, narrationCount) - (countByType.get('timing-conflict') ?? 0) / Math.max(1, narrationCount * 2));
  const continuity = clamp01(
    1 -
      ((countByType.get('overlap') ?? 0) +
        (countByType.get('track-conflict') ?? 0) +
        (countByType.get('layer-conflict') ?? 0) +
        (countByType.get('transition-gap') ?? 0)) /
        sceneCount,
  );
  const timelineEfficiency = clamp01(1 - deadAirRatio(plan));
  const captionTiming = plan.captions.enabled ? clamp01(1 - (countByType.get('caption-conflict') ?? 0) / Math.max(1, captionCount)) : 1;
  const graphicTiming = graphicsCount > 0 ? clamp01(1 - graphicsOutOfScene(issues) / graphicsCount) : 1;
  const visualRhythm = visualRhythmScore(sceneRegions);
  const audioRhythm = audioRhythmScore(plan, sceneCount);
  const scenePacing = scenePacingScore(plan, sceneRegions, sceneCount);
  const completeness = completenessScore(plan, sceneRegions, sceneCount);

  const scores: TimelineScores = {
    synchronization,
    continuity,
    timelineEfficiency,
    captionTiming,
    graphicTiming,
    visualRhythm,
    audioRhythm,
    scenePacing,
    completeness,
  };
  const overall = clamp01(
    synchronization * 0.2 +
      continuity * 0.15 +
      timelineEfficiency * 0.1 +
      captionTiming * 0.1 +
      graphicTiming * 0.1 +
      visualRhythm * 0.1 +
      audioRhythm * 0.1 +
      scenePacing * 0.1 +
      completeness * 0.05,
  );

  return {
    schemaVersion: '1.0.0',
    planId: plan.planId,
    scores: { ...scores, overall },
    issues,
    affectedRegionIds: affectedRegionIdsFor(plan, issues),
    passed: overall >= passThreshold,
    revision,
  };
}

function deadAirRatio(plan: TimelinePlan): number {
  const entries = [...plan.synchronization.narration].sort((a, b) => a.startMs - b.startMs);
  let deadMs = 0;
  for (let i = 1; i < entries.length; i += 1) {
    const gap = entries[i]!.startMs - entries[i - 1]!.endMs;
    if (gap > 1200) deadMs += gap;
  }
  return Math.min(1, deadMs / Math.max(1, plan.metadata.durationMs));
}

function graphicsOutOfScene(issues: TimelineIssue[]): number {
  return issues.filter((issue) => issue.type === 'timing-conflict' && issue.detail.startsWith('graphic')).length;
}

function visualRhythmScore(sceneRegions: TimelinePlan['regions']): number {
  if (sceneRegions.length < 2) return 1;
  const durations = sceneRegions.map((region) => region.endMs - region.startMs);
  const mean = durations.reduce((sum, value) => sum + value, 0) / durations.length;
  const variance = durations.reduce((sum, value) => sum + (value - mean) ** 2, 0) / durations.length;
  const cv = Math.sqrt(variance) / mean;
  // Moderate variety is ideal; monotone and wildly uneven pacing both score lower.
  return clamp01(1 - Math.abs(cv - 0.4) * 1.2);
}

function audioRhythmScore(plan: TimelinePlan, sceneCount: number): number {
  const musicSceneIds = new Set(plan.synchronization.music.map((entry) => entry.sceneId).filter((id): id is string => id !== undefined));
  const musicCoverage = musicSceneIds.size / sceneCount;
  const silenceRatio = Math.min(1, plan.synchronization.silence.length / sceneCount);
  return clamp01(0.7 * musicCoverage + 0.3 * silenceRatio);
}

function scenePacingScore(plan: TimelinePlan, sceneRegions: TimelinePlan['regions'], sceneCount: number): number {
  const durations = sceneRegions.map((region) => region.endMs - region.startMs);
  const mean = durations.length > 0 ? durations.reduce((sum, value) => sum + value, 0) / durations.length : 0;
  const extremeCount = durations.filter((value) => value > mean * EXTREME_SCENE_MULTIPLE).length;
  const extremePenalty = mean > 0 ? (extremeCount / sceneCount) * 0.5 : 0;
  const gapPenalty = plan.validation.issues.filter((issue) => issue.type === 'transition-gap').length / sceneCount;
  return clamp01(1 - gapPenalty - extremePenalty);
}

function completenessScore(plan: TimelinePlan, sceneRegions: TimelinePlan['regions'], sceneCount: number): number {
  const assetCoverage = sceneRegions.filter((region) => region.assetRefs.length > 0).length / sceneCount;
  const frameMs = 1000 / plan.metadata.fps;
  const lastEnd = plan.regions.reduce((max, region) => Math.max(max, region.endMs), 0);
  const durationCoverage = Math.abs(plan.metadata.durationMs - lastEnd) <= frameMs ? 1 : 0.8;
  const trackCoverage = Math.min(1, plan.tracks.length / 5);
  const layerCoverage = plan.layers.length > 0 ? 1 : 0;
  return clamp01(0.4 * assetCoverage + 0.2 * durationCoverage + 0.2 * trackCoverage + 0.2 * layerCoverage);
}

function affectedRegionIdsFor(plan: TimelinePlan, issues: TimelineIssue[]): string[] {
  const regionIdBySceneId = new Map(
    plan.regions.filter((region) => region.kind === 'scene' && region.sceneId).map((region) => [region.sceneId ?? '', region.id]),
  );
  const ids = new Set<string>();
  for (const issue of issues) {
    if (issue.regionId) ids.add(issue.regionId);
    if (issue.sceneId) {
      const regionId = regionIdBySceneId.get(issue.sceneId);
      if (regionId) ids.add(regionId);
    }
  }
  return [...ids];
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}
