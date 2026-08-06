import { describe, expect, it } from 'vitest';
import type { ScenePlan, SceneShot } from '@cineflow/shared';
import { scenePlanSchema } from '@cineflow/shared';
import { applySceneRevision, evaluateScenePlan } from './reviewer.js';

function scene(id: string, overrides: Partial<SceneShot> = {}): SceneShot {
  return {
    id,
    narrationRef: 'chapter-1:para-0',
    startTimeSec: 0,
    endTimeSec: 12,
    estimatedDurationSec: 12,
    narrativePurpose: 'establish the subject and the stakes',
    viewerObjective: 'form a mental picture of the subject',
    emotion: 'curiosity',
    energy: 0.6,
    revealStage: 'setup',
    visualGoal: 'show the aqueduct in context',
    primarySubject: 'aqueduct',
    secondarySubject: '',
    action: 'slow pan over the subject',
    location: 'the topic landscape',
    historicalPeriod: '',
    timeOfDay: 'morning',
    requiredVisualType: 'stock-video',
    visualComplexity: 0.5,
    expectedMotion: 'smooth pan',
    cameraLanguage: 'wide-shot',
    transitionStyle: 'hard-cut',
    soundPriority: 'medium',
    musicIntensity: 0.5,
    silenceOpportunity: false,
    graphicOpportunity: false,
    expectedVisualDensity: 0.5,
    sceneConfidence: 0.8,
    composition: {
      subjectPlacement: 'center',
      negativeSpace: 0.6,
      focusDirection: 'screen-right',
      depth: 0.8,
      foreground: 'framing arch',
      background: 'the topic landscape',
      visualHierarchy: 'environment leads, subject anchored center',
    },
    ...overrides,
  };
}

function makePlan(scenes: SceneShot[]): ScenePlan {
  return scenePlanSchema.parse({
    schemaVersion: '1.0.0',
    scriptId: 'roman-engineering',
    scenes,
    storyboard: scenes.map((s) => ({
      sceneId: s.id,
      purpose: s.narrativePurpose,
      visualDescription: s.visualGoal,
      cameraDirection: s.expectedMotion,
      motionIntent: s.action,
      transition: s.transitionStyle,
      timing: `${s.estimatedDurationSec}s`,
      expectedAssets: ['stock video of aqueduct'],
      graphicPlaceholders: [],
      audioNotes: 'balanced mix',
    })),
    continuity: { violations: [], passed: true },
    timing: scenes.map((s) => ({ sceneId: s.id, durationSec: s.estimatedDurationSec, attentionCurve: 'hold' })),
    totalDurationSec: scenes.reduce((a, s) => a + s.estimatedDurationSec, 0),
    sceneConfidence: 0.8,
  });
}

describe('evaluateScenePlan', () => {
  it('passes a strong, varied plan', () => {
    const plan = makePlan([
      scene('s1', { cameraLanguage: 'wide-shot', transitionStyle: 'hard-cut' }),
      scene('s2', { cameraLanguage: 'close-up', transitionStyle: 'cross-dissolve', revealStage: 'climax' }),
      scene('s3', { cameraLanguage: 'drone', transitionStyle: 'fade', revealStage: 'resolution', emotion: 'satisfaction' }),
    ]);
    const review = evaluateScenePlan(plan);
    expect(review.passed).toBe(true);
    expect(review.scores.overall).toBeGreaterThanOrEqual(0.7);
    expect(review.scores).toHaveProperty('narrationAlignment');
    expect(review.scores).toHaveProperty('viewerEngagement');
  });

  it('flags every scene on the same camera as monotone', () => {
    const plan = makePlan([
      scene('s1', { cameraLanguage: 'wide-shot' }),
      scene('s2', { cameraLanguage: 'wide-shot' }),
      scene('s3', { cameraLanguage: 'wide-shot' }),
    ]);
    const review = evaluateScenePlan(plan);
    expect(review.issues.some((i) => i.type === 'monotone-camera')).toBe(true);
    expect(review.affectedSceneIds).toContain('s1');
  });

  it('flags a missing reveal as a high-severity engagement issue', () => {
    const plan = makePlan([
      scene('s1', { revealStage: 'setup' }),
      scene('s2', { revealStage: 'build' }),
    ]);
    const review = evaluateScenePlan(plan);
    expect(review.issues.some((i) => i.type === 'emotion-flat' && i.severity === 'high')).toBe(true);
  });

  it('reports continuity violations from the plan report', () => {
    const plan = makePlan([scene('s1'), scene('s2')]);
    plan.continuity = {
      violations: [
        {
          axis: 'timeline',
          severity: 'high',
          betweenSceneIds: ['s1', 's2'],
          detail: 'morning to night jump',
          recommendation: 'add a transition',
        },
      ],
      passed: false,
    };
    const review = evaluateScenePlan(plan);
    expect(review.issues.some((i) => i.type === 'continuity-violation')).toBe(true);
    expect(review.passed).toBe(false);
  });

  it('respects a custom threshold', () => {
    const plan = makePlan([
      scene('s1', { cameraLanguage: 'wide-shot', transitionStyle: 'hard-cut' }),
      scene('s2', { cameraLanguage: 'close-up', transitionStyle: 'cross-dissolve', revealStage: 'climax' }),
    ]);
    expect(evaluateScenePlan(plan, { threshold: 0.95 }).passed).toBe(false);
    expect(evaluateScenePlan(plan, { threshold: 0.5 }).passed).toBe(true);
  });
});

describe('applySceneRevision', () => {
  it('revises only the affected scenes', () => {
    const plan = makePlan([
      scene('s1', { cameraLanguage: 'wide-shot' }),
      scene('s2', { cameraLanguage: 'wide-shot' }),
      scene('s3', { cameraLanguage: 'wide-shot' }),
    ]);
    const review = evaluateScenePlan(plan);
    const revised = applySceneRevision(plan, review);
    expect(revised).toHaveLength(3);
    // at least one scene changes camera, and the change is limited to affected scenes
    const changed = revised.filter((s, i) => s.cameraLanguage !== plan.scenes[i]!.cameraLanguage);
    expect(changed.length).toBeGreaterThan(0);
    expect(changed.every((s) => review.affectedSceneIds.includes(s.id))).toBe(true);
  });

  it('leaves unaffected scenes untouched', () => {
    const plan = makePlan([
      scene('s1', { cameraLanguage: 'wide-shot' }),
      scene('s2', { cameraLanguage: 'close-up', revealStage: 'climax' }),
    ]);
    const review = evaluateScenePlan(plan);
    const revised = applySceneRevision(plan, review);
    const s2 = revised.find((s) => s.id === 's2');
    expect(s2?.cameraLanguage).toBe('close-up');
  });

  it('shortens dragging scenes', () => {
    const plan = makePlan([
      scene('s1', { estimatedDurationSec: 60 }),
      scene('s2', { estimatedDurationSec: 12 }),
      scene('s3', { estimatedDurationSec: 12 }),
    ]);
    const review = evaluateScenePlan(plan);
    const revised = applySceneRevision(plan, review);
    const s1 = revised.find((s) => s.id === 's1');
    expect(s1?.estimatedDurationSec).toBeLessThan(60);
  });

  it('keeps every revised scene schema-valid', () => {
    const plan = makePlan([
      scene('s1', { cameraLanguage: 'wide-shot', estimatedDurationSec: 60 }),
      scene('s2', { cameraLanguage: 'wide-shot' }),
    ]);
    const review = evaluateScenePlan(plan);
    const revised = applySceneRevision(plan, review);
    for (const s of revised) {
      expect(s.cameraLanguage.length).toBeGreaterThan(0);
      expect(s.transitionStyle.length).toBeGreaterThan(0);
      expect(s.estimatedDurationSec).toBeGreaterThan(0);
    }
  });
});
