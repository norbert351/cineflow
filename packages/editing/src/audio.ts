import type { AudioInteraction, TimelinePlan } from '@cineflow/shared';
import { sceneRegions } from '@cineflow/edit-decisions';
import type { EditAnalysis } from './analysis.js';

/**
 * Audio interaction planner. The Editing Director creates audio interaction
 * instructions only — voiceover ducking, music reduction, sfx cues, silence,
 * impact cues, transition cues, and ambient layers. Final audio mixing
 * belongs to the Audio Director.
 */

export function planAudioInteractions(input: {
  timelinePlan: TimelinePlan;
  analysis: EditAnalysis;
}): AudioInteraction[] {
  const { timelinePlan: plan, analysis } = input;
  const scenes = sceneRegions(plan);
  const musicByScene = new Set(plan.synchronization.music.map((entry) => entry.sceneId));
  const sfxByScene = new Set(plan.synchronization.sfx.map((entry) => entry.sceneId));
  const narrationBySceneId = new Map<string, TimelinePlan['synchronization']['narration']>();
  for (const entry of plan.synchronization.narration) {
    const existing = narrationBySceneId.get(entry.sceneId) ?? [];
    existing.push(entry);
    narrationBySceneId.set(entry.sceneId, existing);
  }

  const interactions: AudioInteraction[] = [];
  const energyByScene = new Map(analysis.scenes.map((scene) => [scene.sceneId, scene.energy]));

  for (const scene of scenes) {
    const narration = narrationBySceneId.get(scene.sceneId) ?? [];
    const hasMusic = musicByScene.has(scene.sceneId);
    const energy = energyByScene.get(scene.sceneId) ?? 0.5;

    if (hasMusic && narration.length > 0) {
      interactions.push({
        interactionId: `audio-${scene.sceneId}-duck`,
        kind: 'voiceover-ducking',
        regionId: scene.regionId,
        sceneId: scene.sceneId,
        startMs: narration[0]!.startMs,
        endMs: narration[narration.length - 1]!.endMs,
        reason: 'music ducks under narration for clarity',
        confidence: 0.9,
        params: { reductionDb: 6, trigger: 'voiceover' },
      });
    }

    if (hasMusic && narration.length === 0) {
      interactions.push({
        interactionId: `audio-${scene.sceneId}-music`,
        kind: 'music-reduction',
        regionId: scene.regionId,
        sceneId: scene.sceneId,
        startMs: scene.startMs,
        endMs: scene.endMs,
        reason: 'music carries the scene without narration',
        confidence: 0.8,
        params: { reductionDb: 2 },
      });
    }

    if (energy >= 0.7 && !sfxByScene.has(scene.sceneId)) {
      interactions.push({
        interactionId: `audio-${scene.sceneId}-impact`,
        kind: 'impact-cue',
        regionId: scene.regionId,
        sceneId: scene.sceneId,
        startMs: scene.startMs,
        endMs: Math.min(scene.endMs, scene.startMs + 900),
        reason: 'high-energy beat earns an impact cue',
        confidence: 0.75,
        params: { intensity: 0.6 },
      });
    }

    if (plan.synchronization.silence.some((entry) => entry.sceneId === scene.sceneId)) {
      interactions.push({
        interactionId: `audio-${scene.sceneId}-silence`,
        kind: 'silence',
        regionId: scene.regionId,
        sceneId: scene.sceneId,
        startMs: scene.startMs,
        endMs: Math.min(scene.endMs, scene.startMs + 800),
        reason: 'planned silence gives the beat room to breathe',
        confidence: 0.85,
        params: {},
      });
    }

    if (!hasMusic && !sfxByScene.has(scene.sceneId)) {
      interactions.push({
        interactionId: `audio-${scene.sceneId}-ambient`,
        kind: 'ambient-layer',
        regionId: scene.regionId,
        sceneId: scene.sceneId,
        startMs: scene.startMs,
        endMs: scene.endMs,
        reason: 'ambient layer keeps the scene from feeling empty',
        confidence: 0.7,
        params: { gain: 0.3 },
      });
    }
  }

  // Transition cues follow the directed transitions.
  for (const transition of plan.transitions) {
    if (transition.type === 'whip' || transition.type === 'graphic-match') {
      interactions.push({
        interactionId: `audio-transition-${transition.id}`,
        kind: 'transition-cue',
        regionId: `boundary-${transition.fromSceneId}-to-${transition.toSceneId}`,
        sceneId: transition.toSceneId,
        startMs: Math.max(0, transition.boundaryMs - 100),
        endMs: transition.boundaryMs + 300,
        reason: `${transition.type} lands better with a whoosh`,
        confidence: 0.7,
        params: { type: 'whoosh' },
      });
    }
  }

  return interactions;
}
