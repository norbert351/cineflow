import type { ContinuityViolation, ScenePlan, SceneReview, SceneReviewIssue, SceneShot } from '@cineflow/shared';
import { CAMERA_LANGUAGES, SCENE_TRANSITIONS } from '@cineflow/shared';

/**
 * Scene plan reviewer. Scores a ScenePlan across 9 metrics, lists concrete
 * issues, and revises ONLY the affected scenes when quality falls below the
 * threshold. Never regenerates the whole plan: the revision loop targets
 * affectedSceneIds and leaves the rest untouched.
 */

export interface SceneReviewOptions {
  /** Pass threshold 0..1, default 0.7. */
  threshold?: number;
}

const WEIGHTS: { [K in 'narrationAlignment' | 'visualLogic' | 'continuity' | 'pacing' | 'sceneVariety' | 'emotionalProgression' | 'transitionQuality' | 'cameraDiversity' | 'viewerEngagement']: number } = {
  narrationAlignment: 0.15,
  visualLogic: 0.12,
  continuity: 0.15,
  pacing: 0.12,
  sceneVariety: 0.1,
  emotionalProgression: 0.1,
  transitionQuality: 0.1,
  cameraDiversity: 0.08,
  viewerEngagement: 0.08,
};

/** Score a complete ScenePlan. */
export function evaluateScenePlan(plan: ScenePlan, options: SceneReviewOptions = {}): SceneReview {
  const threshold = options.threshold ?? 0.7;
  const scenes = plan.scenes;
  const issues: SceneReviewIssue[] = [];

  const narrationAlignment = narrationAlignmentScore(scenes, issues);
  const visualLogic = visualLogicScore(scenes, issues);
  const continuity = continuityScore(plan.continuity.violations, issues);
  const pacing = pacingScore(scenes, issues);
  const sceneVariety = sceneVarietyScore(scenes, issues);
  const emotionalProgression = emotionalProgressionScore(scenes, issues);
  const transitionQuality = transitionQualityScore(scenes, issues);
  const cameraDiversity = cameraDiversityScore(scenes, issues);
  const viewerEngagement = viewerEngagementScore(scenes, issues);

  const overall = weightedOverall({
    narrationAlignment,
    visualLogic,
    continuity,
    pacing,
    sceneVariety,
    emotionalProgression,
    transitionQuality,
    cameraDiversity,
    viewerEngagement,
  });

  const affectedSceneIds = [...new Set(issues.flatMap((issue) => (issue.sceneId ? [issue.sceneId] : [])))];

  // any high-severity issue fails the plan regardless of the aggregate score
  const hasHighSeverityIssue = issues.some((issue) => issue.severity === 'high');

  return {
    schemaVersion: '1.0.0',
    planId: plan.scriptId,
    scores: {
      narrationAlignment: round(narrationAlignment),
      visualLogic: round(visualLogic),
      continuity: round(continuity),
      pacing: round(pacing),
      sceneVariety: round(sceneVariety),
      emotionalProgression: round(emotionalProgression),
      transitionQuality: round(transitionQuality),
      cameraDiversity: round(cameraDiversity),
      viewerEngagement: round(viewerEngagement),
      overall: round(overall),
    },
    issues,
    affectedSceneIds,
    passed: overall >= threshold && !hasHighSeverityIssue,
    revision: 0,
  };
}

/**
 * Revise only the affected scenes flagged by the review. Returns the revised
 * scene list; scenes not in affectedSceneIds are returned unchanged.
 */
export function applySceneRevision(plan: ScenePlan, review: SceneReview): SceneShot[] {
  const affected = new Set(review.affectedSceneIds);
  const issueByScene = new Map<string, SceneReviewIssue[]>();
  for (const issue of review.issues) {
    if (issue.sceneId) {
      const list = issueByScene.get(issue.sceneId) ?? [];
      list.push(issue);
      issueByScene.set(issue.sceneId, list);
    }
  }

  return plan.scenes.map((scene) => {
    if (!affected.has(scene.id)) return scene;
    return reviseScene(scene, issueByScene.get(scene.id) ?? []);
  });
}

// ---------------------------------------------------------------------------
// Metric scoring
// ---------------------------------------------------------------------------

function narrationAlignmentScore(scenes: readonly SceneShot[], issues: SceneReviewIssue[]): number {
  let aligned = 0;
  for (const scene of scenes) {
    const valid = /^[a-z0-9-]+:para-\d+$/.test(scene.narrationRef) && scene.narrativePurpose.length > 3 && scene.viewerObjective.length > 3;
    if (valid) {
      aligned += 1;
    } else {
      issues.push({
        type: 'narration-mismatch',
        severity: scene.narrativePurpose.length > 3 ? 'low' : 'high',
        detail: `scene ${scene.id} narration ref or purpose is weak: ${scene.narrationRef}`,
        sceneId: scene.id,
      });
    }
  }
  return scenes.length > 0 ? aligned / scenes.length : 0;
}

function visualLogicScore(scenes: readonly SceneShot[], issues: SceneReviewIssue[]): number {
  let sound = 0;
  for (const scene of scenes) {
    const hasComposition = scene.composition !== undefined;
    const coherent = scene.visualGoal.length > 3 && scene.primarySubject.length > 3 && scene.action.length > 3 && scene.location.length > 3;
    if (hasComposition && coherent) {
      sound += 1;
    } else {
      issues.push({
        type: 'visual-logic-break',
        severity: 'medium',
        detail: `scene ${scene.id} lacks a coherent visual goal or composition`,
        sceneId: scene.id,
      });
    }
  }
  return scenes.length > 0 ? sound / scenes.length : 0;
}

function continuityScore(violations: readonly ContinuityViolation[], issues: SceneReviewIssue[]): number {
  if (violations.length === 0) return 1;
  const penalty = violations.reduce((sum, v) => {
    const weight = v.severity === 'high' ? 0.25 : v.severity === 'medium' ? 0.12 : 0.05;
    issues.push({
      type: 'continuity-violation',
      severity: v.severity,
      detail: v.detail,
      sceneId: v.betweenSceneIds[1],
    });
    return sum + weight;
  }, 0);
  return Math.max(0, 1 - penalty);
}

function pacingScore(scenes: readonly SceneShot[], issues: SceneReviewIssue[]): number {
  if (scenes.length < 2) return 1;
  const durations = scenes.map((s) => s.estimatedDurationSec);
  const mean = durations.reduce((a, b) => a + b, 0) / durations.length;
  const variance = durations.reduce((a, d) => a + (d - mean) ** 2, 0) / durations.length;
  const cv = Math.sqrt(variance) / mean;

  // too uniform reads flat, too erratic reads choppy
  let score = 1;
  if (cv < 0.08) {
    score -= 0.3;
    issues.push({
      type: 'pacing-drag',
      severity: 'medium',
      detail: 'scene durations are nearly identical, the video will feel flat',
    });
  } else if (cv > 0.65) {
    score -= 0.3;
    issues.push({
      type: 'pacing-drag',
      severity: 'medium',
      detail: 'scene durations swing wildly',
    });
  }

  // a single scene far longer than the median drags the middle
  const sorted = [...durations].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)] ?? mean;
  const outlier = scenes.find((s) => s.estimatedDurationSec > median * 2.2);
  if (outlier) {
    score -= 0.2;
    issues.push({
      type: 'pacing-drag',
      severity: 'medium',
      detail: `scene ${outlier.id} is much longer than the median and drags the pacing`,
      sceneId: outlier.id,
    });
  }

  return Math.max(0, Math.min(1, score));
}

function sceneVarietyScore(scenes: readonly SceneShot[], issues: SceneReviewIssue[]): number {
  if (scenes.length < 2) return 1;
  const visualTypes = new Set(scenes.map((s) => s.requiredVisualType));
  const subjects = new Set(scenes.map((s) => s.primarySubject));
  const locations = new Set(scenes.map((s) => s.location));

  const variety = (visualTypes.size + Math.min(subjects.size, 4) + Math.min(locations.size, 4)) / 10;
  const score = Math.min(1, variety);

  if (visualTypes.size <= 1) {
    issues.push({
      type: 'redundant-scene',
      severity: 'low',
      detail: 'every scene uses the same visual type',
    });
  }
  return round(Math.max(0, score));
}

function emotionalProgressionScore(scenes: readonly SceneShot[], issues: SceneReviewIssue[]): number {
  if (scenes.length < 2) return 1;
  const stages = scenes.map((s) => s.revealStage);
  const order = ['setup', 'build', 'climax', 'payoff', 'reflection', 'resolution'];
  const indices = stages.map((s) => order.indexOf(s)).filter((i) => i >= 0);

  let forward = 0;
  for (let i = 1; i < indices.length; i += 1) {
    if (indices[i]! >= indices[i - 1]!) forward += 1;
  }
  const progression = forward / Math.max(indices.length - 1, 1);

  const emotions = new Set(scenes.map((s) => s.emotion));
  const emotionScore = Math.min(1, emotions.size / 3);

  const score = (progression + emotionScore) / 2;
  if (progression < 0.7 || emotions.size < 2) {
    issues.push({
      type: 'emotion-flat',
      severity: 'medium',
      detail: 'reveal stages or emotions do not progress through the arc',
    });
  }
  return round(score);
}

function transitionQualityScore(scenes: readonly SceneShot[], issues: SceneReviewIssue[]): number {
  if (scenes.length < 2) return 1;
  const transitions = scenes.slice(1).map((s) => s.transitionStyle);
  const distinct = new Set(transitions);

  // hard cuts everywhere is a missed opportunity
  const hardCutRatio = transitions.filter((t) => t === 'hard-cut').length / transitions.length;
  let score = 0.4 + 0.6 * (distinct.size / Math.min(transitions.length, SCENE_TRANSITIONS.length));

  if (hardCutRatio > 0.8) {
    score -= 0.25;
    issues.push({
      type: 'weak-transition',
      severity: 'medium',
      detail: 'nearly every scene is a hard cut, the flow will feel choppy',
    });
  }

  // repeated identical transition back to back
  for (let i = 1; i < transitions.length; i += 1) {
    if (transitions[i] === transitions[i - 1] && transitions[i] !== 'hard-cut') {
      score -= 0.1;
      issues.push({
        type: 'weak-transition',
        severity: 'low',
        detail: `repeated ${transitions[i]} between scene ${i} and scene ${i + 1}`,
        sceneId: scenes[i + 1]?.id,
      });
      break;
    }
  }

  return Math.max(0, Math.min(1, score));
}

function cameraDiversityScore(scenes: readonly SceneShot[], issues: SceneReviewIssue[]): number {
  if (scenes.length < 2) return 1;
  const used = new Set(scenes.map((s) => s.cameraLanguage));
  const ratio = used.size / Math.min(scenes.length, CAMERA_LANGUAGES.length);
  const score = Math.min(1, 0.3 + 0.7 * ratio);

  if (used.size < 2) {
    issues.push({
      type: 'monotone-camera',
      severity: 'medium',
      detail: 'every scene uses the same camera language',
      sceneId: scenes[0]?.id,
    });
  } else if (ratio < 0.5) {
    issues.push({
      type: 'monotone-camera',
      severity: 'low',
      detail: 'camera languages repeat too often',
      sceneId: scenes[0]?.id,
    });
  }
  return round(score);
}

function viewerEngagementScore(scenes: readonly SceneShot[], issues: SceneReviewIssue[]): number {
  if (scenes.length === 0) return 0;
  const avgEnergy = scenes.reduce((a, s) => a + s.energy, 0) / scenes.length;
  const hasReveal = scenes.some((s) => s.revealStage === 'climax' || s.revealStage === 'payoff');
  const hasSilence = scenes.some((s) => s.silenceOpportunity);
  const hasGraphics = scenes.some((s) => s.graphicOpportunity);

  let score = 0.4 + avgEnergy * 0.3;
  if (hasReveal) score += 0.15;
  if (hasSilence) score += 0.075;
  if (hasGraphics) score += 0.075;

  if (!hasReveal) {
    issues.push({
      type: 'emotion-flat',
      severity: 'high',
      detail: 'no scene delivers a reveal, the video has no payoff moment',
    });
  }
  return Math.max(0, Math.min(1, score));
}

// ---------------------------------------------------------------------------
// Revision (targeted, affected scenes only)
// ---------------------------------------------------------------------------

function reviseScene(scene: SceneShot, issues: readonly SceneReviewIssue[]): SceneShot {
  let revised = { ...scene };

  for (const issue of issues) {
    if (issue.type === 'monotone-camera') {
      const fresh = CAMERA_LANGUAGES.find((lang) => lang !== revised.cameraLanguage);
      if (fresh) revised = { ...revised, cameraLanguage: fresh, expectedMotion: motionFor(fresh) };
    }
    if (issue.type === 'weak-transition') {
      const fresh = SCENE_TRANSITIONS.find((t) => t !== revised.transitionStyle && t !== 'hard-cut');
      if (fresh) revised = { ...revised, transitionStyle: fresh };
    }
    if (issue.type === 'pacing-drag') {
      revised = { ...revised, estimatedDurationSec: Math.max(3, Math.round(revised.estimatedDurationSec * 0.8)) };
    }
    if (issue.type === 'emotion-flat' || issue.type === 'redundant-scene') {
      revised = { ...revised, energy: Math.min(1, Math.round((revised.energy + 0.15) * 100) / 100) };
    }
  }

  return revised;
}

function motionFor(camera: string): string {
  if (camera === 'static') return 'none';
  if (camera === 'slow-motion') return 'slow motion';
  if (camera === 'time-lapse') return 'time lapse';
  return `smooth ${camera.replace(/-/g, ' ')}`;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function weightedOverall(scores: { [K in keyof typeof WEIGHTS]: number }): number {
  let total = 0;
  let weightSum = 0;
  for (const key of Object.keys(WEIGHTS) as (keyof typeof WEIGHTS)[]) {
    total += scores[key] * WEIGHTS[key];
    weightSum += WEIGHTS[key];
  }
  return total / weightSum;
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}
