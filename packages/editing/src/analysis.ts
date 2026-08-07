import type {
  ChannelConfig,
  CreativeBlueprint,
  ScenePlan,
  ScriptReport,
  TimelinePlan,
  VisualPlan,
} from '@cineflow/shared';
import { narrationByScene, sceneRegions } from '@cineflow/edit-decisions';

/**
 * Edit analysis. The Editing Director analyzes the complete production
 * before making individual decisions: narrative progression, creative
 * blueprint, scene purpose, emotion, energy, narration rhythm, timeline
 * structure, audio cues, visual density, and expected viewer attention.
 */

export interface AnalyzedScene {
  sceneId: string;
  regionId: string;
  purpose: string;
  emotion: string;
  energy: number;
  narrationCount: number;
  narrationMs: number;
  visualDensity: number;
  isReveal: boolean;
}

export interface EditAnalysis {
  scenes: AnalyzedScene[];
  chapterBoundaries: number;
  tensionCurve: number[];
  narrationWordsPerMinute: number;
  blueprintTone: string | undefined;
}

export function analyzeEdit(input: {
  channel: ChannelConfig;
  research?: unknown;
  script?: ScriptReport;
  creativeBlueprint?: CreativeBlueprint;
  scenePlan?: ScenePlan;
  visualPlan?: VisualPlan;
  timelinePlan: TimelinePlan;
}): EditAnalysis {
  const { creativeBlueprint, scenePlan, visualPlan, timelinePlan } = input;
  const scenes = sceneRegions(timelinePlan);
  const narration = narrationByScene(timelinePlan);

  const scenePlanById = new Map((scenePlan?.scenes ?? []).map((scene) => [scene.id, scene]));
  const visualById = new Map((visualPlan?.scenes ?? []).map((scene) => [scene.sceneId, scene]));

  const analyzed: AnalyzedScene[] = [];
  const tensionCurve: number[] = [];
  let chapterBoundaries = 0;

  for (const scene of scenes) {
    const scenePlanEntry = scenePlanById.get(scene.sceneId);
    const narrationEntries = narration.get(scene.sceneId) ?? [];
    const narrationMs = narrationEntries.reduce((sum, entry) => sum + (entry.endMs - entry.startMs), 0);
    const cues = timelinePlan.cuePoints.filter((cue) => cue.sceneId === scene.sceneId);
    const effects = timelinePlan.effects.filter((effect) => effect.sceneId === scene.sceneId);
    const graphics = timelinePlan.graphics.entries.filter((graphic) => graphic.sceneId === scene.sceneId);

    analyzed.push({
      sceneId: scene.sceneId,
      regionId: scene.regionId,
      purpose: scenePlanEntry?.narrativePurpose ?? 'unknown',
      emotion: scenePlanEntry?.emotion ?? 'neutral',
      energy: scenePlanEntry?.energy ?? 0.5,
      narrationCount: narrationEntries.length,
      narrationMs,
      visualDensity: Math.min(1, (cues.length + effects.length + graphics.length) / 4),
      isReveal: cues.some((cue) => ['lower-third', 'map', 'diagram', 'infographic'].includes(cue.kind)),
    });
    tensionCurve.push(scenePlanEntry?.energy ?? visualById.get(scene.sceneId)?.confidence ?? 0.5);
  }

  const chapters = new Set<string>();
  for (const entry of timelinePlan.synchronization.narration) {
    chapters.add(entry.chapterId);
  }
  chapterBoundaries = Math.max(0, chapters.size - 1);

  const narrationWords = timelinePlan.synchronization.narration.reduce(
    (sum, entry) => sum + entry.text.trim().split(/\s+/).filter(Boolean).length,
    0,
  );
  const durationMin = Math.max(0.1, timelinePlan.metadata.durationMs / 60000);
  const narrationWordsPerMinute = narrationWords / durationMin;

  return {
    scenes: analyzed,
    chapterBoundaries,
    tensionCurve,
    narrationWordsPerMinute,
    blueprintTone: creativeBlueprint?.primaryEmotion,
  };
}

export { narrationByScene };
