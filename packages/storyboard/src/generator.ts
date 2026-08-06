import type { SceneShot, StoryboardEntry } from '@cineflow/shared';

/**
 * Storyboard generator. Turns the approved scene list into a structured
 * storyboard: one entry per scene, with purpose, visual description, camera
 * direction, motion intent, transition, timing, expected assets, graphic
 * placeholders, and audio notes. Everything derives from the ScenePlan's
 * scene fields, nothing is invented here.
 */

/** Build one storyboard entry per scene, in scene order. */
export function buildStoryboard(scenes: readonly SceneShot[]): StoryboardEntry[] {
  return scenes.map((scene) => ({
    sceneId: scene.id,
    purpose: scene.narrativePurpose,
    visualDescription: describeVisual(scene),
    cameraDirection: `${scene.cameraLanguage.replace(/-/g, ' ')}, ${scene.expectedMotion}`,
    motionIntent: scene.action,
    transition: scene.transitionStyle,
    timing: timingNote(scene),
    expectedAssets: expectedAssets(scene),
    graphicPlaceholders: graphicPlaceholders(scene),
    audioNotes: audioNote(scene),
  }));
}

function describeVisual(scene: SceneShot): string {
  const subject = scene.primarySubject;
  const location = scene.location;
  const base = `${scene.visualGoal}. ${subject} ${scene.action} in ${location}.`;
  return scene.secondarySubject ? `${base} Secondary: ${scene.secondarySubject}.` : base;
}

function timingNote(scene: SceneShot): string {
  const seconds = Math.round(scene.estimatedDurationSec);
  const pace = scene.energy >= 0.8 ? 'fast' : scene.energy >= 0.5 ? 'steady' : 'slow';
  const reveal = scene.revealStage === 'climax' || scene.revealStage === 'payoff' ? ', rests on the reveal' : '';
  return `${seconds}s ${pace}${reveal}`;
}

function expectedAssets(scene: SceneShot): string[] {
  const type = scene.requiredVisualType.replace(/-/g, ' ');
  const subject = scene.primarySubject;
  const location = scene.location;
  const assets = [`${type} of ${subject}`];
  if (location && !location.includes(subject)) {
    assets.push(`${type} context of ${location}`);
  }
  return assets;
}

function graphicPlaceholders(scene: SceneShot): string[] {
  if (!scene.graphicOpportunity) return [];
  const placeholders: string[] = [];
  if (scene.revealStage === 'setup') {
    placeholders.push('location label');
    placeholders.push('subject name overlay');
  }
  if (scene.revealStage === 'reflection') {
    placeholders.push('key-fact recap graphic');
  }
  return placeholders;
}

function audioNote(scene: SceneShot): string {
  const priority = scene.soundPriority === 'high' ? 'full mix' : scene.soundPriority === 'low' ? 'minimal' : 'balanced';
  const music = `music at ${Math.round(scene.musicIntensity * 100)}%`;
  const silence = scene.silenceOpportunity ? ', silence beat available' : '';
  const sfx = scene.expectedMotion === 'none' ? 'no camera movement, let room tone lead' : `${scene.expectedMotion} under the narration`;
  return `${priority}, ${music}${silence}. ${sfx}.`;
}
