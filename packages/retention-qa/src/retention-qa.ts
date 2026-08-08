import type { QualityIssue } from '@cineflow/shared';
import type { AnalysisContext } from '@cineflow/video-analysis';

/**
 * Retention QA predicts drop-off regions from measured behavior: long static
 * sequences, repeated visuals, weak visual change, slow openings, dead
 * sections (silence with no visual change) and weak transitions.
 */

export interface RetentionQaInput {
  analysis: AnalysisContext;
  expectedDurationMs: number;
  maxStaticVisualMs?: number;
  openingChangeMs?: number;
  minSceneDensityPerMin?: number;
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
    issueId: `retention-qa-${counter}`,
    category: 'retention',
    severity,
    startMs,
    endMs,
    description,
    evidence: { method: 'retention-risk-analysis', detail },
    expectedBehavior,
    actualBehavior,
    source: 'retention-qa',
    confidence,
    recommendedAction,
  };
}

function overlaps(a: { startMs: number; endMs: number }, b: { startMs: number; endMs: number }): boolean {
  return a.startMs < b.endMs && a.endMs > b.startMs;
}

export function analyzeRetention(input: RetentionQaInput): QualityIssue[] {
  const issues: QualityIssue[] = [];
  const { analysis, expectedDurationMs } = input;
  const maxStaticMs = input.maxStaticVisualMs ?? 4000;
  const openingMs = input.openingChangeMs ?? 2500;
  const minDensity = input.minSceneDensityPerMin ?? 0.5;
  const detectedMs = analysis.sceneChangesSec.map((seconds) => Math.round(seconds * 1000));

  // Long static sequences.
  for (const range of analysis.repeatedRanges) {
    if (range.durationMs >= maxStaticMs) {
      issues.push(
        issue('high', range.timeMs, range.timeMs + range.durationMs, 'Long static sequence',
          'no visual change for ' + range.durationMs + 'ms',
          'static sequences must stay under the retention budget',
          'the viewer sees the same frame for an extended period',
          'add motion or cut to new material in the edit plan', 0.9),
      );
    }
  }

  // Slow opening.
  const firstChange = detectedMs.length > 0 ? detectedMs[0] ?? Number.POSITIVE_INFINITY : Number.POSITIVE_INFINITY;
  if (firstChange > openingMs) {
    issues.push(
      issue('high', 0, Math.min(openingMs, expectedDurationMs), 'Slow opening',
        firstChange === Number.POSITIVE_INFINITY ? 'no visual change in the opening' : 'first change at ' + firstChange + 'ms',
        'the opening must hook the viewer quickly',
        'the video starts with an unbroken visual',
        'front-load a change in the edit plan', 0.9),
    );
  }

  // Dead sections: silence and no visual change at the same time.
  const silence = analysis.silenceSegments;
  for (const segment of silence) {
    if (segment.durationMs < 1200) continue;
    const noChange = !detectedMs.some((seconds) => {
      const atMs = seconds * 1000;
      return atMs >= segment.startMs + 150 && atMs <= segment.endMs - 150;
    });
    const frozen = analysis.frozenSegments.some((freeze) => overlaps(freeze, segment));
    if (noChange && (frozen || segment.durationMs >= 2500)) {
      issues.push(
        issue('high', segment.startMs, segment.endMs, 'Dead section',
          'silent and visually static for ' + segment.durationMs + 'ms',
          'every section should carry audio or visual motion',
          'the section is both silent and static',
          're-time or replace the section in the timeline plan', 0.88),
      );
    }
  }

  // Repeated visuals as retention drags.
  const seen = new Map<string, number>();
  for (const range of analysis.repeatedRanges) {
    const firstSeen = seen.get(range.hash);
    if (firstSeen !== undefined && Math.abs(firstSeen - range.timeMs) > 800) {
      issues.push(
        issue('medium', Math.min(firstSeen, range.timeMs), Math.max(firstSeen, range.timeMs) + range.durationMs,
          'Repeated visual drags retention',
          'identical footage at ' + firstSeen + 'ms and ' + range.timeMs + 'ms',
          'repeated material reduces perceived variety',
          'the same footage returns later in the video',
          'swap the asset in the visual plan', 0.85),
      );
    } else {
      seen.set(range.hash, range.timeMs);
    }
  }

  // Low scene density.
  const minutes = expectedDurationMs / 60000;
  const density = detectedMs.length / Math.max(0.1, minutes);
  if (expectedDurationMs > 3000 && density < minDensity) {
    issues.push(
      issue('medium', 0, expectedDurationMs, 'Low scene density',
        density.toFixed(2) + ' scene changes per minute',
        'scene density should stay above the retention floor',
        'the video changes visuals too rarely to hold attention',
        'tighten the pacing in the edit plan', 0.8),
    );
  }

  // Weak transitions: consecutive scenes with nearly identical content.
  const hashes = analysis.frameHashes;
  for (let i = 1; i < hashes.length; i += 1) {
    const prev = hashes[i - 1];
    const current = hashes[i];
    if (prev && current && prev.hash === current.hash) continue;
    if (prev && current && Math.abs(current.timeMs - prev.timeMs) <= 1500) {
      const boundary = current.timeMs;
      const planned = detectedMs.some((detected) => Math.abs(detected - boundary) <= 400);
      if (!planned && boundary > 500) {
        issues.push(
          issue('low', boundary - 500, boundary + 500, 'Weak transition',
            'visual change at ' + boundary + 'ms without a planned boundary',
            'transitions should land on planned scene boundaries',
            'an unplanned visual change interrupts the edit rhythm',
            'review the transition schedule in the edit plan', 0.6),
        );
      }
    }
  }

  return issues;
}

export function resetRetentionQaCounter(): void {
  counter = 0;
}
