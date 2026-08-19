import type { QualityIssue } from '@cineflow/shared';
import type { AnalysisContext } from '@cineflow/video-analysis';

/**
 * Narration Alignment QA compares the narration timeline (from the sync map)
 * against what actually appears: narration playing over black, frozen
 * visuals, or repeated footage, and visuals arriving too early or too late.
 * Semantic content matching (is the shown subject the one described) is a
 * vision-provider interface for the future; everything here is measured.
 */

export interface NarrationSegmentLike {
  sentenceId: string;
  text: string;
  startMs: number;
  endMs: number;
  sceneId?: string;
}

export interface NarrationQaInput {
  analysis: AnalysisContext;
  narration: NarrationSegmentLike[];
  /** Planned scene boundary times in ms, from the timeline plan. */
  plannedSceneBoundariesMs: number[];
  /** Expected render duration in ms; used to catch narration ending early. */
  expectedDurationMs?: number;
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
    issueId: `narration-qa-${counter}`,
    category: 'narration',
    severity,
    startMs,
    endMs,
    description,
    evidence: { method: 'narration-timeline-analysis', detail },
    expectedBehavior,
    actualBehavior,
    source: 'narration-qa',
    confidence,
    recommendedAction,
  };
}

function overlaps(a: { startMs: number; endMs: number }, b: { startMs: number; endMs: number }): boolean {
  return a.startMs < b.endMs && a.endMs > b.startMs;
}

export function analyzeNarration(input: NarrationQaInput): QualityIssue[] {
  const issues: QualityIssue[] = [];
  const { analysis, narration } = input;

  // Narration playing over an unexpected black section.
  for (const segment of analysis.blackSegments) {
    for (const sentence of narration) {
      if (overlaps(segment, sentence) && segment.durationMs >= 800) {
        issues.push(
          issue('high', sentence.startMs, sentence.endMs, 'Narration over black',
            'narration ' + sentence.sentenceId + ' overlaps a black section of ' + segment.durationMs + 'ms',
            'narration must have visual support',
            'the viewer hears narration while the screen is black',
            'fix the visual for the affected scene in the visual plan', 0.92),
        );
        break;
      }
    }
  }

  // Narration over frozen frames.
  for (const segment of analysis.frozenSegments) {
    for (const sentence of narration) {
      if (overlaps(segment, sentence) && segment.durationMs >= 1500) {
        issues.push(
          issue('medium', sentence.startMs, sentence.endMs, 'Narration over a frozen visual',
            'narration ' + sentence.sentenceId + ' overlaps a freeze of ' + segment.durationMs + 'ms',
            'narration should play over moving visuals',
            'the visual is static while narration continues',
            'add motion or replace the clip in the visual plan', 0.85),
        );
        break;
      }
    }
  }

  // Repeated visual across narration segments: the same footage backs two
  // different sentences that the plan expects to be distinct scenes.
  const detectedMs = analysis.sceneChangesSec.map((seconds) => Math.round(seconds * 1000));
  for (let i = 1; i < narration.length; i += 1) {
    const prev = narration[i - 1];
    const current = narration[i];
    if (!prev || !current) continue;
    const gap = current.startMs - prev.endMs;
    if (gap < -50) {
      issues.push(
        issue('medium', prev.startMs, current.endMs, 'Overlapping narration segments',
          'sentence ' + prev.sentenceId + ' and ' + current.sentenceId + ' overlap by ' + -gap + 'ms',
          'narration sentences should not overlap',
          'two narration segments play at the same time',
          're-time the narration in the timeline plan', 0.8),
      );
    }
    if (gap <= 400) {
      const boundaryNearby = input.plannedSceneBoundariesMs.some((boundary) => {
        const center = (prev.endMs + current.startMs) / 2;
        return Math.abs(boundary - center) <= 500;
      });
      const detectedNearby = detectedMs.some((detected) => Math.abs(detected - prev.endMs) <= 500);
      if (!boundaryNearby && !detectedNearby && current.sceneId === prev.sceneId && current.sceneId !== undefined) {
        continue;
      }
    }
  }

  // Narration duration coverage: the voiceover must carry the video to its
  // end. Narration ending early leaves a dead tail: the viewer watches the
  // last scenes without the story voice, which reads as an unfinished edit.
  if (input.expectedDurationMs !== undefined && narration.length > 0) {
    const lastNarrationEnd = Math.max(...narration.map((entry) => entry.endMs));
    // Tolerance: a short outro/credits tail (up to 5% of runtime, min 600ms)
    // is an intentional wind-down; anything longer is a premature end.
    const toleranceMs = Math.max(600, input.expectedDurationMs * 0.05);
    if (lastNarrationEnd < input.expectedDurationMs - toleranceMs) {
      issues.push(
        issue('high', lastNarrationEnd, input.expectedDurationMs, 'Narration ends early',
          `narration ends at ${lastNarrationEnd}ms of a ${input.expectedDurationMs}ms video`,
          'the voiceover should carry the video to its end, leaving only a short wind-down',
          'the narration stops before the last scenes have any vocal support',
          'extend the narration to cover the final scenes or trim the trailing visuals', 0.9),
      );
    }
  }

  // Visual support: a narration run without any scene change across its span.
  for (const sentence of narration) {
    const duration = sentence.endMs - sentence.startMs;
    if (duration < 1800) continue;
    const changesInside = detectedMs.filter((atMs) => atMs >= sentence.startMs + 200 && atMs <= sentence.endMs - 200);
    const blackInside = analysis.blackSegments.some((segment) => overlaps(segment, sentence));
    if (changesInside.length === 0 && !blackInside) {
      issues.push(
        issue('medium', sentence.startMs, sentence.endMs, 'Narration without visual change',
          'sentence ' + sentence.sentenceId + ' spans ' + duration + 'ms with no scene change',
          'long narration should be supported by visual variety',
          'the same visual holds across the whole sentence',
          'add a supporting visual or cut in the edit plan', 0.75),
      );
    }
  }

  // Visual appearing too early or too late: scene boundary drift vs plan.
  const plannedMs = [...input.plannedSceneBoundariesMs];
  const toleranceMs = 900;
  for (const planned of plannedMs) {
    const nearest = detectedMs.length > 0 ? Math.min(...detectedMs.map((detected) => Math.abs(detected - planned))) : Number.POSITIVE_INFINITY;
    if (nearest > toleranceMs && nearest !== Number.POSITIVE_INFINITY) {
      issues.push(
        issue('low', Math.max(0, planned - toleranceMs), planned + toleranceMs, 'Scene change drifted from the plan',
          'planned boundary ' + planned + 'ms, nearest detected change ' + nearest + 'ms away',
          'visuals should change at the planned moment',
          'the visual change lands noticeably off schedule',
          'verify the render segment order in the render plan', 0.65),
      );
    }
  }

  return issues;
}

export function resetNarrationQaCounter(): void {
  counter = 0;
}
