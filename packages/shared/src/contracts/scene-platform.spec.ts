import { describe, expect, it } from 'vitest';
import {
  CAMERA_LANGUAGES,
  SCENE_TRANSITIONS,
  compositionPlanSchema,
  continuityReportSchema,
  scenePlanSchema,
  sceneReviewSchema,
  sceneShotSchema,
  storyboardEntrySchema,
  timingPointSchema,
} from './scene-platform.js';

describe('scene platform contracts', () => {
  it('defines 17 camera languages and 11 transitions', () => {
    expect(CAMERA_LANGUAGES).toHaveLength(17);
    expect(CAMERA_LANGUAGES).toContain('push-in');
    expect(SCENE_TRANSITIONS).toHaveLength(11);
    expect(SCENE_TRANSITIONS).toContain('match-cut');
  });

  it('accepts a composition plan', () => {
    expect(
      compositionPlanSchema.parse({
        subjectPlacement: 'rule-of-thirds',
        negativeSpace: 0.4,
        focusDirection: 'screen-left',
        depth: 0.7,
        foreground: 'aqueduct arch',
        background: 'roman skyline',
        visualHierarchy: 'subject leads, background supports',
      }).depth,
    ).toBe(0.7);
  });

  it('accepts a full scene', () => {
    expect(
      sceneShotSchema.parse({
        id: 'scene-1',
        narrationRef: 'chapter-1:para-0',
        startTimeSec: 0,
        endTimeSec: 12,
        estimatedDurationSec: 12,
        narrativePurpose: 'establish scale',
        viewerObjective: 'feel the size of the aqueduct',
        emotion: 'curiosity',
        energy: 0.7,
        revealStage: 'setup',
        visualGoal: 'show the aqueduct stretching to the horizon',
        primarySubject: 'aqueduct',
        secondarySubject: 'valley',
        action: 'aerial pull back',
        location: 'Pont du Gard',
        historicalPeriod: 'Roman era',
        timeOfDay: 'dusk',
        requiredVisualType: 'animation',
        visualComplexity: 0.6,
        expectedMotion: 'slow pull back',
        cameraLanguage: 'drone',
        transitionStyle: 'cross-dissolve',
        soundPriority: 'medium',
        musicIntensity: 0.5,
        silenceOpportunity: false,
        graphicOpportunity: false,
        expectedVisualDensity: 0.7,
        sceneConfidence: 0.8,
      }).id,
    ).toBe('scene-1');
  });

  it('accepts a storyboard entry', () => {
    expect(
      storyboardEntrySchema.parse({
        sceneId: 'scene-1',
        purpose: 'establish scale',
        visualDescription: 'drone over the aqueduct',
        cameraDirection: 'slow pull back',
        motionIntent: 'reveal scale',
        transition: 'cross-dissolve',
        timing: '12s, rests on the arch',
        expectedAssets: ['drone aerial of aqueduct'],
        graphicPlaceholders: ['location label'],
        audioNotes: 'ambient wind, low strings',
      }).sceneId,
    ).toBe('scene-1');
  });

  it('accepts a continuity report and timing points', () => {
    const report = continuityReportSchema.parse({
      violations: [
        {
          axis: 'lighting',
          severity: 'high',
          betweenSceneIds: ['scene-1', 'scene-2'],
          detail: 'dusk to noon jump',
          recommendation: 'keep dusk lighting',
        },
      ],
      passed: false,
    });
    expect(report.violations).toHaveLength(1);
    expect(
      timingPointSchema.parse({ sceneId: 'scene-1', durationSec: 12, attentionCurve: 'rise' }).durationSec,
    ).toBe(12);
  });

  it('accepts a complete scene plan', () => {
    const plan = scenePlanSchema.parse({
      schemaVersion: '1.0.0',
      scriptId: 'roman-engineering',
      scenes: [
        {
          id: 'scene-1',
          narrationRef: 'chapter-1:para-0',
          startTimeSec: 0,
          endTimeSec: 12,
          estimatedDurationSec: 12,
          narrativePurpose: 'establish scale',
          viewerObjective: 'feel the size',
          emotion: 'curiosity',
          energy: 0.7,
          revealStage: 'setup',
          visualGoal: 'show the aqueduct',
          primarySubject: 'aqueduct',
          secondarySubject: '',
          action: 'pull back',
          location: 'Pont du Gard',
          historicalPeriod: '',
          timeOfDay: 'dusk',
          requiredVisualType: 'stock-video',
          visualComplexity: 0.6,
          expectedMotion: 'slow pull back',
          cameraLanguage: 'drone',
          transitionStyle: 'cross-dissolve',
          soundPriority: 'medium',
          musicIntensity: 0.5,
          silenceOpportunity: false,
          graphicOpportunity: false,
          expectedVisualDensity: 0.7,
          sceneConfidence: 0.8,
        },
      ],
      storyboard: [
        {
          sceneId: 'scene-1',
          purpose: 'establish scale',
          visualDescription: 'drone over the aqueduct',
          cameraDirection: 'slow pull back',
          motionIntent: 'reveal scale',
          transition: 'cross-dissolve',
          timing: '12s',
          expectedAssets: [],
          graphicPlaceholders: [],
          audioNotes: 'low strings',
        },
      ],
      continuity: { violations: [], passed: true },
      timing: [{ sceneId: 'scene-1', durationSec: 12, attentionCurve: 'rise' }],
      totalDurationSec: 12,
      sceneConfidence: 0.8,
    });
    expect(plan.scenes).toHaveLength(1);
  });

  it('accepts a scene review', () => {
    const review = sceneReviewSchema.parse({
      schemaVersion: '1.0.0',
      planId: 'roman-engineering',
      scores: {
        narrationAlignment: 0.8,
        visualLogic: 0.8,
        continuity: 0.7,
        pacing: 0.8,
        sceneVariety: 0.7,
        emotionalProgression: 0.8,
        transitionQuality: 0.8,
        cameraDiversity: 0.7,
        viewerEngagement: 0.8,
        overall: 0.77,
      },
      issues: [{ type: 'continuity-violation', severity: 'medium', detail: 'lighting jump', sceneId: 'scene-2' }],
      affectedSceneIds: ['scene-2'],
      passed: true,
      revision: 1,
    });
    expect(review.scores.overall).toBe(0.77);
  });
});
