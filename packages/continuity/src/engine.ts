import type { ContinuityReport, ContinuityViolation, SceneShot } from '@cineflow/shared';

/**
 * Continuity engine. Detects violations across 7 axes: timeline,
 * character, historical, geographical, lighting, emotional, and visual.
 */

export function checkContinuity(scenes: readonly SceneShot[]): ContinuityReport {
  const violations: ContinuityViolation[] = [];

  for (let i = 1; i < scenes.length; i += 1) {
    const prev = scenes[i - 1]!;
    const curr = scenes[i]!;

    // timeline: time of day should not jump wildly without a reason
    if (prev.timeOfDay !== 'unknown' && curr.timeOfDay !== 'unknown' && prev.timeOfDay !== curr.timeOfDay) {
      const jump = timeJumpSeverity(prev.timeOfDay, curr.timeOfDay);
      if (jump) {
        violations.push({
          axis: 'timeline',
          severity: jump,
          betweenSceneIds: [prev.id, curr.id],
          detail: `${prev.timeOfDay} to ${curr.timeOfDay} without a transition reason`,
          recommendation: 'add a cross dissolve or an establishing shot for the time change',
        });
      }
    }

    // historical: period should not flip
    if (prev.historicalPeriod && curr.historicalPeriod && prev.historicalPeriod !== curr.historicalPeriod) {
      violations.push({
        axis: 'historical',
        severity: 'high',
        betweenSceneIds: [prev.id, curr.id],
        detail: `period jumps from ${prev.historicalPeriod} to ${curr.historicalPeriod}`,
        recommendation: 'reorder or split the scene to respect the period',
      });
    }

    // geographical: location should not teleport without a transition cue
    if (prev.location !== curr.location) {
      const bothKnown = prev.location.length > 0 && curr.location.length > 0;
      if (bothKnown && prev.transitionStyle !== 'cross-dissolve' && prev.transitionStyle !== 'fade' && prev.transitionStyle !== 'whip') {
        violations.push({
          axis: 'geographical',
          severity: 'medium',
          betweenSceneIds: [prev.id, curr.id],
          detail: `${prev.location} to ${curr.location} without a spatial transition`,
          recommendation: 'use a cross dissolve or establish the new location',
        });
      }
    }

    // lighting: visual density drop signals lighting inconsistency
    if (Math.abs(prev.expectedVisualDensity - curr.expectedVisualDensity) > 0.6) {
      violations.push({
        axis: 'lighting',
        severity: 'medium',
        betweenSceneIds: [prev.id, curr.id],
        detail: `visual density swings ${prev.expectedVisualDensity} to ${curr.expectedVisualDensity}`,
        recommendation: 'smooth the lighting or add a transition to justify the shift',
      });
    }

    // emotional: emotions should follow the arc, not flip randomly
    if (prev.emotion === 'tension' && curr.emotion === 'satisfaction') {
      violations.push({
        axis: 'emotional',
        severity: 'low',
        betweenSceneIds: [prev.id, curr.id],
        detail: 'tension to satisfaction skips the payoff',
        recommendation: 'insert the reveal before resolving',
      });
    }

    // visual: repeated identical camera and subject is a continuity risk
    if (prev.cameraLanguage === curr.cameraLanguage && prev.primarySubject === curr.primarySubject) {
      violations.push({
        axis: 'visual',
        severity: 'low',
        betweenSceneIds: [prev.id, curr.id],
        detail: `repeated ${prev.cameraLanguage} on ${prev.primarySubject}`,
        recommendation: 'vary the camera or subject to keep visual continuity interesting',
      });
    }
  }

  // character: same primary subject should keep a consistent style
  checkCharacterConsistency(scenes, violations);

  return {
    violations,
    passed: violations.every((v) => v.severity !== 'high'),
  };
}

function timeJumpSeverity(from: string, to: string): ContinuityViolation['severity'] | null {
  const order = ['dawn', 'morning', 'noon', 'afternoon', 'dusk', 'night'];
  const fi = order.indexOf(from);
  const ti = order.indexOf(to);
  if (fi < 0 || ti < 0) return null;
  const gap = Math.abs(fi - ti);
  if (gap >= 3) return 'high';
  if (gap >= 2) return 'medium';
  return null;
}

function checkCharacterConsistency(scenes: readonly SceneShot[], violations: ContinuityViolation[]): void {
  for (let i = 1; i < scenes.length; i += 1) {
    const prev = scenes[i - 1]!;
    const curr = scenes[i]!;
    if (prev.primarySubject === curr.primarySubject && prev.historicalPeriod !== curr.historicalPeriod) {
      violations.push({
        axis: 'character',
        severity: 'high',
        betweenSceneIds: [prev.id, curr.id],
        detail: `character ${prev.primarySubject} appears in two periods`,
        recommendation: 'unify the period or split the character arc',
      });
    }
  }
}
