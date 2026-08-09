import type { QualityIssue } from '@cineflow/shared';
import type { AnalysisContext } from '@cineflow/video-analysis';

/**
 * Creative QA evaluates whether the finished video actually follows the
 * approved creative intent: opening strength, narrative progression, pacing,
 * visual variety, reveal timing, transitions and the ending.
 */

export interface PlannedSceneLike {
  sceneId: string;
  startMs: number;
  endMs: number;
  /** Visual assets backing the scene, in order of appearance. */
  assetRefs: string[];
}

export interface CreativeQaInput {
  analysis: AnalysisContext;
  scenes: PlannedSceneLike[];
  expectedDurationMs: number;
  /** A slow opening is one with no visual change before this time. */
  openingChangeMs?: number;
  /** Maximum tolerated duration for the final scene before it reads as a dead tail. */
  maxFinalSceneMs?: number;
}

let counter = 0;

function issue(
  severity: QualityIssue['severity'],
  startMs: number,
  endMs: number,
  description: string,
  detail: string,
  expectedBehavior: string,
  actualBehavior: string,
  recommendedAction: string,
  confidence: number,
): QualityIssue {
  counter += 1;
  return {
    issueId: `creative-qa-${counter}`,
    category: 'creative',
    severity,
    startMs,
    endMs,
    description,
    evidence: { method: 'creative-structure-analysis', detail },
    expectedBehavior,
    actualBehavior,
    source: 'creative-qa',
    confidence,
    recommendedAction,
  };
}

export function analyzeCreative(input: CreativeQaInput): QualityIssue[] {
  const issues: QualityIssue[] = [];
  const { analysis, scenes, expectedDurationMs } = input;
  const openingMs = input.openingChangeMs ?? 2500;
  const maxFinalMs = input.maxFinalSceneMs ?? 6000;
  // Editorial scene changes are confirmed against the PLAN; raw scdet events
  // that do not coincide with a planned boundary are technical frame changes
  // (fades, motion, compression) and never count as editorial scenes.
  const confirmed = analysis.sceneChangeStats?.confirmedBoundarySec ?? [];
  const confirmedMs = confirmed.map((seconds) => Math.round(seconds * 1000));
  const technicalChanges = analysis.sceneChangeStats?.technicalFrameChanges ?? analysis.sceneChangesSec.length;
  const detectedMs = analysis.sceneChangesSec.map((seconds) => Math.round(seconds * 1000));
  // Opening strength uses the earliest RAW visual change (motion reads as a
  // technical frame change); editorial confirmation is not required for the
  // opening to be considered alive.
  const rawFirst = detectedMs.length > 0 ? (detectedMs[0] ?? Number.POSITIVE_INFINITY) : Number.POSITIVE_INFINITY;
  const confirmedFirst = confirmedMs.length > 0 ? (confirmedMs[0] ?? Number.POSITIVE_INFINITY) : Number.POSITIVE_INFINITY;
  const firstChange = Math.min(rawFirst, confirmedFirst);

  // Opening strength: the first scene must establish visual motion early.
  if (firstChange > openingMs || (confirmedMs.length === 0 && detectedMs.length === 0)) {
    const firstScene = scenes[0];
    issues.push(
      issue('high', 0, Math.min(openingMs, expectedDurationMs), 'Weak opening',
        firstChange === Number.POSITIVE_INFINITY ? 'no visual change detected' : 'first confirmed change at ' + firstChange + 'ms',
        'the opening should hook the viewer within the first seconds',
        'the first visual holds without change past the opening window',
        're-cut the opening scene in the edit plan', 0.88),
    );
    void firstScene;
  }

  // Ending satisfaction: a long static final scene reads as a dead tail.
  const lastScene = scenes[scenes.length - 1];
  if (lastScene) {
    const lastDuration = lastScene.endMs - lastScene.startMs;
    if (lastDuration > maxFinalMs) {
      issues.push(
        issue('medium', lastScene.startMs, lastScene.endMs, 'Ending drags',
          'final scene holds for ' + lastDuration + 'ms',
          'the ending should land and wrap up without lingering',
          'the final scene overstays its welcome',
          'trim the final scene in the edit plan', 0.8),
      );
    }
  }

  // Narrative progression: planned scene order should be visible as confirmed
  // editorial scene changes; a missing change between consecutive distinct
  // scenes means the render collapsed two scenes into one.
  for (let i = 1; i < scenes.length; i += 1) {
    const prev = scenes[i - 1];
    const current = scenes[i];
    if (!prev || !current) continue;
    const sameAssets = prev.assetRefs.length > 0 && prev.assetRefs.join(',') === current.assetRefs.join(',');
    if (sameAssets) continue;
    const boundary = current.startMs;
    const changeNearby = confirmedMs.some((detected) => Math.abs(detected - boundary) <= 450) ||
      (confirmedMs.length === 0 && detectedMs.some((detected) => Math.abs(detected - boundary) <= 450));
    if (!changeNearby) {
      issues.push(
        issue('medium', prev.endMs - 250, current.startMs + 250, 'Missing scene change',
          'scene ' + prev.sceneId + ' to ' + current.sceneId + ' shows no confirmed visual change at ' + boundary + 'ms',
          'distinct planned scenes should be visible as visual changes',
          'the render plays two planned scenes as one continuous visual',
          'check the render segment order for the affected region', 0.82),
      );
    }
  }

  // Visual variety: the render should contain at least as many distinct
  // visuals as planned scenes.
  const uniqueHashes = new Set(analysis.frameHashes.map((sample) => sample.hash));
  if (scenes.length >= 3 && uniqueHashes.size < scenes.length * 0.5) {
    issues.push(
      issue('medium', 0, expectedDurationMs, 'Low visual variety',
        uniqueHashes.size + ' distinct sampled visuals for ' + scenes.length + ' planned scenes',
        'a multi-scene video should show distinct material per scene',
        'fewer than half the planned scenes are visually distinct',
        'diversify the assets in the visual plan', 0.8),
    );
  }

  // Pacing: measured TECHNICAL frame changes vs planned scene count. A high
  // technical count with healthy editorial confirmation is not over-editing.
  if (scenes.length >= 3 && technicalChanges > 0) {
    const ratio = technicalChanges / scenes.length;
    if (ratio > 2.2) {
      issues.push(
        issue('low', 0, expectedDurationMs, 'Over-edited',
          technicalChanges + ' technical frame changes for ' + scenes.length + ' planned scenes',
          'the edit should stay close to the approved scene count',
          'the render changes visuals far more often than planned',
          'review the edit plan rhythm decisions', 0.7),
      );
    }
  }

  return issues;
}

export function resetCreativeQaCounter(): void {
  counter = 0;
}
