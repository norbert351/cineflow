import type { QualityIssue, RepeatedAsset } from '@cineflow/shared';
import type { AnalysisContext, RepeatedRange } from '@cineflow/video-analysis';

/**
 * Visual QA evaluates what actually appears on screen: repeated footage,
 * frozen frames, black sections, missing visuals, unexpected crops and
 * visual density, compared against the approved timeline. It never trusts
 * the metadata, it measures the rendered pixels.
 */

export interface VisualQaInput {
  analysis: AnalysisContext;
  /** Planned scene regions with their asset refs, in order. */
  scenes: Array<{ sceneId: string; startMs: number; endMs: number; assetRefs?: string[] }>;
  /** Scene boundaries in seconds as detected by the plan's own design. */
  plannedSceneBoundariesMs: number[];
  expectedDurationMs: number;
  /** Planned dip-to-black windows that should not be flagged as black errors. */
  intentionalBlackMs?: Array<{ startMs: number; endMs: number }>;
  maxStaticVisualMs?: number;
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
    issueId: `visual-qa-${counter}`,
    category: 'visual',
    severity,
    startMs,
    endMs,
    description,
    evidence: { method: 'ffmpeg-visual-analysis', detail },
    expectedBehavior,
    actualBehavior,
    source: 'visual-qa',
    confidence,
    recommendedAction,
  };
}

function overlaps(a: { startMs: number; endMs: number }, b: { startMs: number; endMs: number }): boolean {
  return a.startMs < b.endMs && a.endMs > b.startMs;
}

export function analyzeVisual(input: VisualQaInput): QualityIssue[] {
  const issues: QualityIssue[] = [];
  const { analysis, scenes, expectedDurationMs } = input;
  const intentional = input.intentionalBlackMs ?? [];
  const maxStaticMs = input.maxStaticVisualMs ?? 4000;

  // Missing video stream is a critical render failure.
  if (!analysis.probe.videoStream) {
    issues.push(
      issue('critical', 0, expectedDurationMs, 'Rendered video has no video stream',
        'probe found no video stream',
        'the artifact must contain a playable video stream',
        'the file contains no video',
        're-render the video track', 0.99),
    );
    return issues;
  }

  // Unexpected black sections (excluding planned dip-to-black windows).
  for (const segment of analysis.blackSegments) {
    const intentionalOverlap = intentional.some((window) => overlaps(segment, window) && segment.durationMs <= window.endMs - window.startMs + 200);
    if (intentionalOverlap) continue;
    const severity: QualityIssue['severity'] = segment.durationMs >= 3000 ? 'critical' : segment.durationMs >= 1200 ? 'high' : 'medium';
    issues.push(
      issue(severity, segment.startMs, segment.endMs, 'Unexpected black section',
        'black ' + segment.durationMs + 'ms at ' + segment.startMs + '-' + segment.endMs + 'ms',
        'the timeline only contains black where a dip-to-black transition is planned',
        'the render contains black outside any planned black window',
        'check the source clip and transition for the affected region', 0.93),
    );
  }

  // Frozen frames.
  for (const segment of analysis.frozenSegments) {
    if (segment.durationMs < 500) continue;
    const severity: QualityIssue['severity'] = segment.durationMs >= 2500 ? 'high' : 'medium';
    issues.push(
      issue(severity, segment.startMs, segment.endMs, 'Frozen frame section',
        'no frame change for ' + segment.durationMs + 'ms',
        'motion assets should show continuous motion',
        'the frame is static for an extended period',
        'replace the static clip or add motion in the edit plan', 0.9),
    );
  }

  // Repeated footage: identical frame hash reappearing at a different time.
  const seenHashes = new Map<string, number>();
  for (const range of analysis.repeatedRanges) {
    const firstSeen = seenHashes.get(range.hash);
    if (firstSeen !== undefined && Math.abs(firstSeen - range.timeMs) > 800) {
      const severity: QualityIssue['severity'] = range.durationMs >= 1500 ? 'high' : 'medium';
      const affectedScenes = scenesForRange(scenes, range.timeMs, range.durationMs);
      issues.push({
        ...issue(severity, Math.min(firstSeen, range.timeMs), Math.max(firstSeen, range.timeMs) + range.durationMs,
          'Repeated footage',
          'identical frames at ' + firstSeen + 'ms and ' + range.timeMs + 'ms',
          'each scene should show distinct visual material',
          'the same footage appears twice in the render',
          'swap the repeated asset in the visual plan', 0.92),
        rootCause: 'the same source asset or a visually identical segment plays in more than one region',
        expectedImprovement: 'each repeated occurrence uses a distinct asset, reducing repeated footage to zero',
        affectedSceneIds: affectedScenes.length > 0 ? affectedScenes : undefined,
      });
    } else {
      seenHashes.set(range.hash, range.timeMs);
    }
  }

  // Long static ranges (duplicate frames in a row) beyond the channel budget.
  for (const range of analysis.repeatedRanges) {
    if (range.durationMs >= maxStaticMs) {
      issues.push(
        issue('medium', range.timeMs, range.timeMs + range.durationMs, 'Long static visual',
          'static for ' + range.durationMs + 'ms',
          'static visuals should stay under the channel budget',
          'the visual does not change for an extended period',
          'shorten the hold or add motion', 0.85),
      );
    }
  }

  // Scene coverage: detected scene changes vs planned scene boundaries.
  const detectedMs = analysis.sceneChangesSec.map((seconds) => Math.round(seconds * 1000));
  if (scenes.length > 1 && detectedMs.length > 0) {
    let matched = 0;
    for (const boundary of input.plannedSceneBoundariesMs) {
      if (detectedMs.some((detected) => Math.abs(detected - boundary) <= 400)) matched += 1;
    }
    const ratio = matched / input.plannedSceneBoundariesMs.length;
    if (ratio < 0.5) {
      issues.push(
        issue('medium', 0, expectedDurationMs, 'Scene coverage mismatch',
          'matched ' + matched + ' of ' + input.plannedSceneBoundariesMs.length + ' planned boundaries',
          'detected scene changes should align with planned boundaries',
          'most planned boundaries have no matching visual change',
          'verify the render order and asset sequence', 0.8),
      );
    }
  }

  // Under-editing: far fewer visual changes than planned scenes.
  const minutes = expectedDurationMs / 60000;
  const changesPerMin = detectedMs.length / Math.max(0.1, minutes);
  if (scenes.length > 0 && changesPerMin < 0.5 && expectedDurationMs > 2000) {
    issues.push(
      issue('medium', 0, expectedDurationMs, 'Visual density too low',
        changesPerMin.toFixed(2) + ' scene changes per minute',
        'the render should change visuals at least as often as planned scenes',
        'the video is visually static for most of its runtime',
        're-time scenes in the timeline plan', 0.78),
    );
  }

  // Wrong resolution / unexpected crop.
  const video = analysis.probe.videoStream;
  if (video) {
    const width = video.width;
    const height = video.height;
    const aspect = width / Math.max(1, height);
    if (aspect < 1.2 || aspect > 2.2) {
      issues.push(
        issue('high', 0, expectedDurationMs, 'Unexpected aspect ratio',
          width + 'x' + height + ' aspect ' + aspect.toFixed(2),
          'the render should match the planned 16:9 layout',
          'the frame aspect is outside the expected range',
          're-render with the correct resolution', 0.95),
      );
    }
  }

  return issues;
}

export function resetVisualQaCounter(): void {
  counter = 0;
}

// ---------------------------------------------------------------------------
// Asset reuse classification (intentional continuity vs lazy reuse)
// ---------------------------------------------------------------------------

function sceneIndexFor(scenes: VisualQaInput['scenes'], ms: number): number {
  return scenes.findIndex((scene) => ms >= scene.startMs && ms < scene.endMs);
}

function scenesForRange(scenes: VisualQaInput['scenes'], startMs: number, durationMs: number): string[] {
  const start = sceneIndexFor(scenes, startMs);
  const end = sceneIndexFor(scenes, startMs + Math.min(durationMs, 2000));
  const ids = new Set<string>();
  for (const idx of [start, end]) {
    const scene = idx >= 0 ? scenes[idx] : undefined;
    if (scene) ids.add(scene.sceneId);
  }
  return [...ids];
}

/**
 * Classify every repeated footage range: intentional when all occurrences sit
 * inside one scene or in adjacent scenes (continuity), lazy when the same
 * footage recurs across unrelated, non-adjacent regions. The report can then
 * distinguish a deliberate visual motif from asset-reuse shortcuts.
 */
export function analyzeReuse(analysis: AnalysisContext, scenes: VisualQaInput['scenes']): RepeatedAsset[] {
  const repeatedAssets: RepeatedAsset[] = [];
  const byHash = new Map<string, RepeatedRange[]>();
  for (const range of analysis.repeatedRanges) {
    const list = byHash.get(range.hash) ?? [];
    list.push(range);
    byHash.set(range.hash, list);
  }
  for (const [hash, ranges] of byHash) {
    if (ranges.length < 2) continue;
    const occurrences = ranges.length;
    const first = ranges[0]!;
    const sceneIndices = ranges.map((range) => sceneIndexFor(scenes, range.timeMs)).filter((idx) => idx >= 0);
    const unique = new Set(sceneIndices);
    let classification: RepeatedAsset['classification'];
    let recommendation: string;
    if (unique.size <= 1 || (unique.size === 2 && Math.abs([...unique][0]! - [...unique][1]!) <= 1)) {
      classification = 'intentional';
      recommendation = 'keep: the footage serves one continuous idea or an adjacent-scene motif';
    } else {
      classification = 'lazy';
      recommendation = 'swap the repeated asset in the visual plan for the non-adjacent scene usages';
    }
    repeatedAssets.push({
      hash,
      occurrences,
      timeMs: first.timeMs,
      durationMs: first.durationMs,
      scenes: sceneIndices.map((idx) => scenes[idx]?.sceneId ?? 'unknown'),
      classification,
      recommendation,
    });
  }
  return repeatedAssets;
}
