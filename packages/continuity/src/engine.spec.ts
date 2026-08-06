import { describe, expect, it } from 'vitest';
import type { SceneShot } from '@cineflow/shared';
import { checkContinuity } from './engine.js';

function scene(id: string, overrides: Partial<SceneShot>): SceneShot {
  return {
    id,
    narrationRef: 'chapter-1:para-0',
    startTimeSec: 0,
    endTimeSec: 10,
    estimatedDurationSec: 10,
    narrativePurpose: 'establish',
    viewerObjective: 'understand',
    emotion: 'curiosity',
    energy: 0.6,
    revealStage: 'setup',
    visualGoal: 'show',
    primarySubject: 'aqueduct',
    secondarySubject: '',
    action: 'slow pan',
    location: 'forum',
    historicalPeriod: 'Roman era',
    timeOfDay: 'morning',
    requiredVisualType: 'stock-video',
    visualComplexity: 0.5,
    expectedMotion: 'slow pan',
    cameraLanguage: 'wide-shot',
    transitionStyle: 'hard-cut',
    soundPriority: 'medium',
    musicIntensity: 0.5,
    silenceOpportunity: false,
    graphicOpportunity: false,
    expectedVisualDensity: 0.5,
    sceneConfidence: 0.8,
    ...overrides,
  };
}

describe('checkContinuity', () => {
  it('passes a clean sequence', () => {
    const report = checkContinuity([
      scene('s1', { timeOfDay: 'morning', location: 'forum' }),
      scene('s2', { timeOfDay: 'morning', location: 'forum', cameraLanguage: 'close-up' }),
    ]);
    expect(report.violations).toHaveLength(0);
    expect(report.passed).toBe(true);
  });

  it('flags a large time-of-day jump', () => {
    const report = checkContinuity([
      scene('s1', { timeOfDay: 'morning' }),
      scene('s2', { timeOfDay: 'night' }),
    ]);
    expect(report.violations.some((v) => v.axis === 'timeline' && v.severity === 'high')).toBe(true);
    expect(report.passed).toBe(false);
  });

  it('flags a historical period flip', () => {
    const report = checkContinuity([
      scene('s1', { historicalPeriod: 'Roman era' }),
      scene('s2', { historicalPeriod: 'Medieval era' }),
    ]);
    expect(report.violations.some((v) => v.axis === 'historical')).toBe(true);
  });

  it('flags a location teleport without a spatial transition', () => {
    const report = checkContinuity([
      scene('s1', { location: 'forum', transitionStyle: 'hard-cut' }),
      scene('s2', { location: 'colosseum', transitionStyle: 'hard-cut' }),
    ]);
    expect(report.violations.some((v) => v.axis === 'geographical')).toBe(true);
  });

  it('allows a location change with a cross dissolve', () => {
    const report = checkContinuity([
      scene('s1', { location: 'forum', transitionStyle: 'cross-dissolve' }),
      scene('s2', { location: 'colosseum', transitionStyle: 'hard-cut' }),
    ]);
    expect(report.violations.some((v) => v.axis === 'geographical')).toBe(false);
  });

  it('flags repeated camera and subject', () => {
    const report = checkContinuity([
      scene('s1', { cameraLanguage: 'wide-shot', primarySubject: 'aqueduct' }),
      scene('s2', { cameraLanguage: 'wide-shot', primarySubject: 'aqueduct' }),
    ]);
    expect(report.violations.some((v) => v.axis === 'visual')).toBe(true);
  });
});
