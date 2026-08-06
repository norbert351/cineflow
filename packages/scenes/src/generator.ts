import type { CompositionPlan, CreativeBlueprint, RevealStage, SceneShot, ScriptReport, TimeOfDay, VisualType } from '@cineflow/shared';
import { sceneShotSchema } from '@cineflow/shared';
import { chooseCamera } from '@cineflow/camera';
import { chooseTransition, type TransitionContext } from '@cineflow/transitions';
import { planComposition } from '@cineflow/composition';
import { attentionCurveFor, sceneDurationSec } from '@cineflow/timing';

/**
 * Scene generator. Converts narration into visual beats. Scene boundaries
 * follow storytelling, never sentence boundaries: a narration paragraph
 * becomes one scene unless the blueprint's reveal stage demands a split
 * at a hook or payoff beat.
 */

export interface SceneGenerationInput {
  script: ScriptReport;
  blueprint: CreativeBlueprint;
  readingSpeedWpm?: number;
}

export interface SceneBeat {
  narrationRef: string;
  narrationText: string;
  revealStage: RevealStage;
}

/** Build narration beats from the script's chapters. */
export function narrationBeats(script: ScriptReport): SceneBeat[] {
  const beats: SceneBeat[] = [];
  const stages: RevealStage[] = ['setup', 'build', 'climax', 'payoff', 'reflection', 'resolution'];
  const chapterCount = script.narration.length;

  script.narration.forEach((chapter, chapterIndex) => {
    chapter.paragraphs.forEach((paragraph, paragraphIndex) => {
      // First chapter opens the setup, last chapter closes on the resolution
      const position = chapterCount > 1 ? chapterIndex / (chapterCount - 1) : 0;
      const stageIndex = Math.min(stages.length - 1, Math.round(position * (stages.length - 1)));
      beats.push({
        narrationRef: `${chapter.chapterId}:para-${paragraphIndex}`,
        narrationText: paragraph.text,
        revealStage: stages[stageIndex]!,
      });
    });
  });

  return beats;
}

/** Generate one scene per narration beat with full cinematic intent. */
export function generateScenes(input: SceneGenerationInput): SceneShot[] {
  const wpm = input.readingSpeedWpm ?? 150;
  const beats = narrationBeats(input.script);
  const emotionById = new Map(input.blueprint.emotionTimeline.map((e) => [e.chapterId, e]));
  const energyById = new Map(input.blueprint.chapterEnergy.map((e) => [e.chapterId, e]));
  const densityById = new Map(input.blueprint.visualDensityTargets.map((e) => [e.chapterId, e]));

  let cursor = 0;
  const scenes: SceneShot[] = [];
  let previous: SceneShot | undefined;

  beats.forEach((beat, index) => {
    const chapterId = beat.narrationRef.split(':')[0]!;
    const emotion = emotionById.get(chapterId);
    const energy = energyById.get(chapterId)?.energy ?? 0.5;
    const density = densityById.get(chapterId)?.density ?? 0.5;
    const isRevealPayoff = beat.revealStage === 'climax' || beat.revealStage === 'payoff';

    const camera = chooseCamera({
      purpose: purposeFor(beat.revealStage),
      emotion: emotion?.primary ?? 'curiosity',
      revealStage: beat.revealStage,
      energy,
      visualType: visualTypeFor(beat.revealStage),
      previousLanguages: previous ? [previous.cameraLanguage] : [],
    });

    const transitionContext: TransitionContext = {
      fromEmotion: previous?.emotion ?? 'curiosity',
      toEmotion: emotion?.primary ?? 'curiosity',
      fromRevealStage: previous?.revealStage ?? 'setup',
      toRevealStage: beat.revealStage,
      fromTimeOfDay: previous?.timeOfDay ?? 'unknown',
      toTimeOfDay: timeOfDayFor(beat.revealStage),
      fromLocation: previous?.location ?? 'topic landscape',
      toLocation: locationFor(beat.revealStage),
      silence: false,
    };
    const transition = previous ? chooseTransition(transitionContext) : 'hard-cut';

    const composition: CompositionPlan = planComposition({
      cameraLanguage: camera,
      emotion: emotion?.primary ?? 'curiosity',
      visualComplexity: density,
      primarySubject: subjectFor(beat.revealStage),
      location: locationFor(beat.revealStage),
    });

    const attention = attentionCurveFor(energy, beat.revealStage);
    const duration = sceneDurationSec({
      narrationWords: beat.narrationText.split(/\s+/).length,
      readingSpeedWpm: wpm,
      energy,
      visualComplexity: density,
      revealStage: beat.revealStage,
      attentionCurve: attention,
    });

    const scene: SceneShot = {
      id: `scene-${index + 1}`,
      narrationRef: beat.narrationRef,
      startTimeSec: cursor,
      endTimeSec: cursor + duration,
      estimatedDurationSec: duration,
      narrativePurpose: purposeFor(beat.revealStage),
      viewerObjective: viewerObjectiveFor(beat.revealStage),
      emotion: emotion?.primary ?? 'curiosity',
      energy,
      revealStage: beat.revealStage,
      visualGoal: visualGoalFor(beat.revealStage, subjectFor(beat.revealStage)),
      primarySubject: subjectFor(beat.revealStage),
      secondarySubject: isRevealPayoff ? 'the reveal' : '',
      action: actionFor(camera, beat.revealStage),
      location: locationFor(beat.revealStage),
      historicalPeriod: '',
      timeOfDay: timeOfDayFor(beat.revealStage),
      requiredVisualType: visualTypeFor(beat.revealStage),
      visualComplexity: Math.round(density * 100) / 100,
      expectedMotion: motionFor(camera),
      cameraLanguage: camera,
      transitionStyle: transition,
      soundPriority: soundFor(beat.revealStage),
      musicIntensity: emotion?.energy ?? 0.5,
      silenceOpportunity: input.blueprint.silencePlan.length > 0 && beat.revealStage === 'payoff',
      graphicOpportunity: beat.revealStage === 'setup' || beat.revealStage === 'reflection',
      expectedVisualDensity: Math.round(density * 100) / 100,
      sceneConfidence: Math.min(1, Math.round((0.7 + duration / 60) * 100) / 100),
      composition,
    };

    scenes.push(sceneShotSchema.parse(scene));
    previous = scene;
    cursor += duration;
  });

  return scenes;
}

function purposeFor(stage: RevealStage): string {
  const map: Record<RevealStage, string> = {
    setup: 'establish the subject and the stakes',
    build: 'deepen the explanation with detail',
    climax: 'escalate toward the turning point',
    payoff: 'deliver the reveal',
    reflection: 'reflect on the meaning',
    resolution: 'close with the takeaway',
  };
  return map[stage];
}

function viewerObjectiveFor(stage: RevealStage): string {
  const map: Record<RevealStage, string> = {
    setup: 'form a mental picture of the subject',
    build: 'understand how it works',
    climax: 'feel the tension rise',
    payoff: 'experience the reveal landing',
    reflection: 'connect the pieces',
    resolution: 'leave with the key idea',
  };
  return map[stage];
}

function visualGoalFor(stage: RevealStage, subject: string): string {
  const map: Record<RevealStage, string> = {
    setup: `show ${subject} in context`,
    build: `reveal the structure of ${subject}`,
    climax: `intensify the view of ${subject}`,
    payoff: `land the key image of ${subject}`,
    reflection: `pull back to show ${subject} whole`,
    resolution: `end on a memorable image of ${subject}`,
  };
  return map[stage];
}

function subjectFor(stage: RevealStage): string {
  const map: Record<RevealStage, string> = {
    setup: 'the topic subject',
    build: 'the mechanism',
    climax: 'the turning point',
    payoff: 'the reveal subject',
    reflection: 'the whole scene',
    resolution: 'the closing image',
  };
  return map[stage];
}

function locationFor(stage: RevealStage): string {
  const map: Record<RevealStage, string> = {
    setup: 'the topic landscape',
    build: 'the working environment',
    climax: 'the site of the turning point',
    payoff: 'the reveal location',
    reflection: 'a vantage point',
    resolution: 'the closing view',
  };
  return map[stage];
}

function timeOfDayFor(stage: RevealStage): TimeOfDay {
  const map: Record<RevealStage, TimeOfDay> = {
    setup: 'morning',
    build: 'noon',
    climax: 'afternoon',
    payoff: 'dusk',
    reflection: 'night',
    resolution: 'night',
  };
  return map[stage];
}

function visualTypeFor(stage: RevealStage): VisualType {
  const map: Record<RevealStage, VisualType> = {
    setup: 'stock-video',
    build: 'diagram',
    climax: 'stock-video',
    payoff: 'animation',
    reflection: 'stock-image',
    resolution: 'stock-video',
  };
  return map[stage];
}

function actionFor(camera: string, stage: RevealStage): string {
  if (camera === 'drone') return 'aerial sweep across the subject';
  if (camera === 'push-in') return 'slow push toward the reveal';
  if (camera === 'handheld') return 'unstable tracking of the action';
  if (camera === 'static') return `hold frame as ${stage} narration lands`;
  return `${camera.replace(/-/g, ' ')} move over the subject`;
}

function motionFor(camera: string): string {
  if (camera === 'static') return 'none';
  if (camera === 'slow-motion') return 'slow motion';
  if (camera === 'time-lapse') return 'time lapse';
  return `smooth ${camera.replace(/-/g, ' ')}`;
}

function soundFor(stage: RevealStage): 'none' | 'low' | 'medium' | 'high' {
  const map: Record<RevealStage, 'none' | 'low' | 'medium' | 'high'> = {
    setup: 'medium',
    build: 'low',
    climax: 'high',
    payoff: 'high',
    reflection: 'low',
    resolution: 'medium',
  };
  return map[stage];
}
