import type { RhythmMap, RhythmMetrics, RhythmIssue, TimelinePlan } from '@cineflow/shared';
import { clamp01, narrationByScene, sceneRegions } from '@cineflow/edit-decisions';

/**
 * Rhythm engine. Measures shot durations, cut frequency, scene and narration
 * density, information density, visual change frequency, and emotional
 * intensity, then detects slow sections, over-edited sections, repetitive
 * sections, long static sequences, rapid cuts, and abrupt pacing changes.
 * Pacing is adaptive: different content requires different rhythm, so the
 * engine never enforces a universal scene duration.
 */

export interface PacingDirective {
  regionId: string;
  sceneId: string;
  currentMs: number;
  targetMs: number;
  adjustment: 'shorter' | 'longer' | 'hold';
  reason: string;
  source: string;
}

export const RAPID_CUT_THRESHOLD_MS = 2500;
export const LONG_STATIC_MS = 8000;
export const OVER_EDITED_CUTS_PER_MIN = 40;
export const ABRUPT_RATIO = 4;

export function analyzeRhythm(plan: TimelinePlan): RhythmMap {
  const scenes = sceneRegions(plan);
  const sceneCount = scenes.length;
  const durationMs = Math.max(1, plan.metadata.durationMs);
  const durationMin = durationMs / 60000;

  const durations = scenes.map((scene) => scene.durationMs);
  const averageShotDurationMs = sceneCount > 0 ? durations.reduce((sum, d) => sum + d, 0) / sceneCount : 0;
  const variance =
    sceneCount > 1
      ? Math.sqrt(durations.reduce((sum, d) => sum + (d - averageShotDurationMs) ** 2, 0) / sceneCount)
      : 0;

  const cutFrequencyPerMin = sceneCount > 1 ? ((sceneCount - 1) / durationMin) : 0;
  const sceneDensityPerMin = sceneCount / durationMin;

  const narration = plan.synchronization.narration;
  const narrationWords = narration.reduce((sum, entry) => sum + wordCount(entry.text), 0);
  const narrationDensityWpm = narrationWords / Math.max(0.1, durationMin);

  const densitySignals =
    narration.length + plan.effects.length + plan.graphics.entries.length + plan.cuePoints.length;
  const informationDensity = clamp01(densitySignals / Math.max(1, durationMin * 10));

  const motionEffects = plan.effects.filter((effect) => ['zoom', 'pan', 'ken-burns', 'parallax', 'camera-shake'].includes(effect.kind)).length;
  const visualChangeFrequencyPerMin = (sceneCount + motionEffects) / Math.max(0.1, durationMin);

  const musicScenes = new Set(plan.synchronization.music.map((entry) => entry.sceneId)).size;
  const emotionalIntensity = clamp01(
    0.4 +
      (plan.effects.length / Math.max(1, sceneCount)) * 0.2 +
      (musicScenes / Math.max(1, sceneCount)) * 0.2 +
      (plan.synchronization.silence.length / Math.max(1, sceneCount)) * 0.1,
  );

  const metrics: RhythmMetrics = {
    averageShotDurationMs,
    shotDurationVarianceMs: variance,
    cutFrequencyPerMin,
    sceneCount,
    sceneDensityPerMin,
    narrationDensityWpm,
    informationDensity,
    visualChangeFrequencyPerMin,
    emotionalIntensity,
  };

  const issues = detectRhythmIssues(plan, scenes, averageShotDurationMs, cutFrequencyPerMin);

  return { metrics, issues };
}

function detectRhythmIssues(
  plan: TimelinePlan,
  scenes: ReturnType<typeof sceneRegions>,
  averageShotDurationMs: number,
  cutFrequencyPerMin: number,
): RhythmIssue[] {
  const issues: RhythmIssue[] = [];
  const effectsByScene = new Map<string, number>();
  for (const effect of plan.effects) {
    effectsByScene.set(effect.sceneId, (effectsByScene.get(effect.sceneId) ?? 0) + 1);
  }
  const narrationScenes = narrationByScene(plan);

  if (scenes.length > 0 && averageShotDurationMs > LONG_STATIC_MS) {
    issues.push({
      type: 'slow-section',
      startMs: scenes[0]!.startMs,
      endMs: scenes[scenes.length - 1]!.endMs,
      severity: 'medium',
      detail: `average shot duration of ${Math.round(averageShotDurationMs)}ms is beyond ${LONG_STATIC_MS}ms`,
    });
  }

  if (scenes.length > 1 && cutFrequencyPerMin > OVER_EDITED_CUTS_PER_MIN) {
    issues.push({
      type: 'over-edited',
      startMs: scenes[0]!.startMs,
      endMs: scenes[scenes.length - 1]!.endMs,
      severity: 'high',
      detail: `${Math.round(cutFrequencyPerMin)} cuts per minute exceeds the ${OVER_EDITED_CUTS_PER_MIN} ceiling`,
    });
  }

  if (scenes.length > 0 && averageShotDurationMs < RAPID_CUT_THRESHOLD_MS) {
    issues.push({
      type: 'rapid-cuts',
      startMs: scenes[0]!.startMs,
      endMs: scenes[scenes.length - 1]!.endMs,
      severity: 'medium',
      detail: `average shot duration of ${Math.round(averageShotDurationMs)}ms is below ${RAPID_CUT_THRESHOLD_MS}ms`,
    });
  }

  for (let i = 0; i < scenes.length; i += 1) {
    const scene = scenes[i]!;
    const effects = effectsByScene.get(scene.sceneId) ?? 0;
    const hasNarration = (narrationScenes.get(scene.sceneId)?.length ?? 0) > 0;
    const isHold = plan.regions.some((region) => region.sceneId === scene.sceneId && (region.kind === 'hold' || region.kind === 'freeze'));

    if ((isHold || effects === 0) && !hasNarration && scene.durationMs > LONG_STATIC_MS) {
      issues.push({
        type: 'long-static-sequence',
        regionId: scene.regionId,
        startMs: scene.startMs,
        endMs: scene.endMs,
        severity: scene.durationMs > LONG_STATIC_MS * 1.5 ? 'high' : 'medium',
        detail: `scene ${scene.sceneId} is a static hold for ${scene.durationMs}ms without narration or motion`,
      });
    }

    if (i > 0) {
      const previous = scenes[i - 1]!;
      const ratio = Math.max(previous.durationMs, scene.durationMs) / Math.max(1, Math.min(previous.durationMs, scene.durationMs));
      if (ratio > ABRUPT_RATIO && previous.durationMs !== scene.durationMs) {
        issues.push({
          type: 'abrupt-pacing-change',
          regionId: scene.regionId,
          startMs: previous.endMs,
          endMs: scene.endMs,
          severity: 'low',
          detail: `scene ${scene.sceneId} duration (${scene.durationMs}ms) shifts ${Math.round(ratio)}x from scene ${previous.sceneId} (${previous.durationMs}ms)`,
        });
      }
    }

    if (i > 0 && Math.abs(scenes[i - 1]!.durationMs - scene.durationMs) <= Math.max(200, scene.durationMs * 0.05)) {
      issues.push({
        type: 'repetitive-section',
        regionId: scene.regionId,
        startMs: scene.startMs,
        endMs: scene.endMs,
        severity: 'low',
        detail: `scene ${scene.sceneId} matches the duration of the previous scene (${scene.durationMs}ms)`,
      });
    }
  }

  return issues;
}

export function recommendPacing(plan: TimelinePlan, rhythm: RhythmMap): PacingDirective[] {
  const scenes = sceneRegions(plan);
  const directives: PacingDirective[] = [];
  const narrationScenes = narrationByScene(plan);
  const issuesByRegion = new Map<string, RhythmIssue>();
  for (const issue of rhythm.issues) {
    if (issue.regionId) issuesByRegion.set(issue.regionId, issue);
  }

  for (let i = 0; i < scenes.length; i += 1) {
    const scene = scenes[i]!;
    const hasNarration = (narrationScenes.get(scene.sceneId)?.length ?? 0) > 0;
    const issue = issuesByRegion.get(scene.regionId);
    const hasRevealCue = plan.cuePoints.some(
      (cue) => cue.sceneId === scene.sceneId && ['lower-third', 'map', 'diagram', 'infographic'].includes(cue.kind),
    );
    const isAfterRapidCluster =
      i >= 2 &&
      scenes[i - 1]!.durationMs < RAPID_CUT_THRESHOLD_MS &&
      scenes[i - 2]!.durationMs < RAPID_CUT_THRESHOLD_MS;

    if (issue?.type === 'long-static-sequence') {
      directives.push({
        regionId: scene.regionId,
        sceneId: scene.sceneId,
        currentMs: scene.durationMs,
        targetMs: Math.max(2000, scene.durationMs - 2000),
        adjustment: 'shorter',
        reason: 'static hold without narration exceeds the attention budget',
        source: `rhythm:${issue.type}`,
      });
    } else if (isAfterRapidCluster && !hasNarration) {
      directives.push({
        regionId: scene.regionId,
        sceneId: scene.sceneId,
        currentMs: scene.durationMs,
        targetMs: Math.min(scene.durationMs + 1000, scene.durationMs * 1.25),
        adjustment: 'longer',
        reason: 'breathing room after a rapid cut cluster',
        source: 'rhythm:rapid-cuts-recovery',
      });
    } else if (!hasNarration && !hasRevealCue && scene.durationMs > LONG_STATIC_MS) {
      directives.push({
        regionId: scene.regionId,
        sceneId: scene.sceneId,
        currentMs: scene.durationMs,
        targetMs: Math.max(2000, scene.durationMs - 1500),
        adjustment: 'shorter',
        reason: 'no narration and no reveal cue to justify the length',
        source: 'rhythm:adaptive-pacing',
      });
    } else {
      directives.push({
        regionId: scene.regionId,
        sceneId: scene.sceneId,
        currentMs: scene.durationMs,
        targetMs: scene.durationMs,
        adjustment: 'hold',
        reason: hasNarration ? 'narration drives the scene duration' : 'scene pacing is already appropriate',
        source: 'rhythm:adaptive-pacing',
      });
    }
  }

  return directives;
}

function wordCount(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}
