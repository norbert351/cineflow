import type { QualityIssue } from '@cineflow/shared';

/**
 * Caption QA checks the caption plan against the narration timeline: timing,
 * coverage, line length, safe zones and render presence. OCR of the burned
 * captions is a provider interface for the future, the deterministic part
 * validates the plan and the rendered bottom band activity.
 */

export interface CaptionEntryLike {
  id: string;
  text: string;
  startMs: number;
  endMs: number;
  sceneId?: string;
}

export interface NarrationLike {
  sentenceId: string;
  text: string;
  startMs: number;
  endMs: number;
  sceneId?: string;
}

export interface CaptionQaInput {
  captionsEnabled: boolean;
  captions: CaptionEntryLike[];
  narration: NarrationLike[];
  maxCharsPerLine: number;
  resolution: { width: number; height: number };
  /** Bottom-band max luminance sampled during caption intervals, optional. */
  captionBandActivity?: number[];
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
    issueId: `caption-qa-${counter}`,
    category: 'caption',
    severity,
    startMs,
    endMs,
    description,
    evidence: { method: 'caption-plan-analysis', detail },
    expectedBehavior,
    actualBehavior,
    source: 'caption-qa',
    confidence,
    recommendedAction,
  };
}

function overlaps(a: { startMs: number; endMs: number }, b: { startMs: number; endMs: number }): boolean {
  return a.startMs < b.endMs && a.endMs > b.startMs;
}

export function analyzeCaptions(input: CaptionQaInput): QualityIssue[] {
  const issues: QualityIssue[] = [];
  const { captions, narration, maxCharsPerLine } = input;

  if (!input.captionsEnabled) return issues;

  // Missing captions: narration sentence with no caption covering it.
  for (const sentence of narration) {
    const covered = captions.some((caption) => overlaps(caption, sentence));
    if (!covered) {
      issues.push(
        issue('medium', sentence.startMs, sentence.endMs, 'Missing caption for narration',
          'sentence ' + sentence.sentenceId + ' has no caption',
          'every narration sentence should carry a caption',
          'the sentence plays without any caption',
          'add a caption entry in the timeline plan', 0.9),
      );
    }
  }

  // Unexpected captions: caption with no narration underneath.
  for (const caption of captions) {
    const backed = narration.some((sentence) => overlaps(caption, sentence));
    if (!backed) {
      issues.push(
        issue('medium', caption.startMs, caption.endMs, 'Caption without narration',
          'caption ' + caption.id + ' has no narration overlap',
          'captions should support spoken narration',
          'a caption appears with nothing being said',
          'remove or re-time the caption', 0.85),
      );
    }
  }

  // Caption/narration sync: caption must start near the sentence start.
  for (const sentence of narration) {
    const match = captions.find((caption) => overlaps(caption, sentence));
    if (!match) continue;
    const offset = Math.abs(match.startMs - sentence.startMs);
    if (offset > 600) {
      issues.push(
        issue('medium', sentence.startMs, sentence.endMs, 'Caption timing offset',
          'caption starts ' + offset + 'ms from the narration start',
          'captions should start within 600ms of the sentence',
          'the caption is visibly out of sync with the narration',
          're-time the caption entry in the timeline plan', 0.8),
      );
    }
    const duration = match.endMs - match.startMs;
    if (duration < 700) {
      issues.push(
        issue('low', match.startMs, match.endMs, 'Caption too short',
          'caption visible for ' + duration + 'ms',
          'captions should stay readable for at least 700ms',
          'the caption flashes too quickly to read',
          'lengthen the caption duration', 0.75),
      );
    }
  }

  // Line length overflow.
  for (const caption of captions) {
    const longestLine = Math.max(...caption.text.split('\n').map((line) => line.length));
    if (longestLine > maxCharsPerLine) {
      issues.push(
        issue('medium', caption.startMs, caption.endMs, 'Caption line overflow',
          longestLine + ' chars exceeds the ' + maxCharsPerLine + ' char budget',
          'caption lines must fit the channel budget',
          'a caption line is too long for the safe zone',
          're-wrap the caption text', 0.88),
      );
    }
  }

  // Rendered presence: captions planned but no bottom-band activity.
  if (input.captionBandActivity !== undefined && captions.length > 0) {
    const active = input.captionBandActivity.filter((luma) => luma > 40).length;
    if (active === 0) {
      issues.push(
        issue('high', captions[0]?.startMs ?? 0, captions[captions.length - 1]?.endMs ?? 0,
          'Captions missing from the render',
          'no caption-band luminance activity across sampled caption intervals',
          'captions should be burned into the rendered video',
          'the bottom caption band shows no caption pixels',
          're-render with the subtitle burn step enabled', 0.82),
      );
    }
  }

  return issues;
}

export function resetCaptionQaCounter(): void {
  counter = 0;
}
