import type { QualityIssue } from '@cineflow/shared';
import type { AnalysisContext } from '@cineflow/video-analysis';

/**
 * Audio QA evaluates the rendered mix: voiceover presence, clipping, silence,
 * levels, duration and sync against the plan. It never mixes audio, it only
 * evaluates the result.
 */

export interface AudioQaInput {
  analysis: AnalysisContext;
  /** Audio tracks from the render plan. */
  audioTracks: Array<{ id: string; kind: string; startMs: number; endMs?: number }>;
  expectedDurationMs: number;
  minSilenceMs?: number;
  /**
   * Narration windows from the approved timeline. Silence at a window edge is
   * an intentional pause; silence fully inside a window is an unnatural gap.
   */
  narrationWindows?: Array<{ startMs: number; endMs: number }>;
  /**
   * Silence explicitly planned by the edit (timeline synchronization.silence).
   * Planned silence is intentional by definition and never flagged as a defect.
   */
  plannedSilence?: Array<{ startMs: number; endMs: number }>;
}

let counter = 0;

function issue(
  category: QualityIssue['category'],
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
    issueId: `audio-qa-${counter}`,
    category,
    severity,
    startMs,
    endMs,
    description,
    evidence: { method: 'ffmpeg-audio-analysis', detail },
    expectedBehavior,
    actualBehavior,
    source: 'audio-qa',
    confidence,
    recommendedAction,
  };
}

export function analyzeAudio(input: AudioQaInput): QualityIssue[] {
  const issues: QualityIssue[] = [];
  const { analysis, audioTracks, expectedDurationMs } = input;
  const minSilenceMs = input.minSilenceMs ?? 300;
  const hasVoiceover = audioTracks.some((track) => track.kind === 'voiceover');
  const hasAnyAudio = audioTracks.length > 0;
  const probeAudio = analysis.probe.audioStream;

  // Missing audio entirely when the plan requires it.
  if (hasAnyAudio && !probeAudio) {
    issues.push(
      issue('audio', 'critical', 0, expectedDurationMs, 'Rendered video has no audio stream but the plan requires audio',
        'plan audio tracks: ' + audioTracks.length + ', probed audio stream: none',
        'the rendered artifact must contain an audio stream',
        'the file contains no audio stream',
        're-render with the audio mix muxed in', 0.99),
    );
  }

  // Missing voiceover when the plan schedules one.
  if (hasVoiceover && probeAudio && analysis.levels.maxVolumeDb !== null && analysis.levels.maxVolumeDb < -50) {
    issues.push(
      issue('audio', 'critical', 0, expectedDurationMs, 'Voiceover missing: audio track is effectively silent',
        'max volume ' + analysis.levels.maxVolumeDb + ' dB, voiceover planned',
        'voiceover energy must be present in the mix',
        'the mix is silent across the whole file',
        're-render with the voiceover track included', 0.95),
    );
  }

  // Severe clipping.
  if (analysis.levels.clipping) {
    issues.push(
      issue('audio', 'critical', 0, expectedDurationMs, 'Audio clipping detected',
        'true peak ' + (analysis.levels.peakDb ?? 0).toFixed(2) + ' dB over full scale',
        'the mix must stay within the headroom limit',
        'samples exceed full scale and are clamped',
        'lower track volumes or reduce gain before encoding', 0.97),
    );
  }

  // Unexpected silence during scheduled audio. Silence inside a planned
  // silence window is intentional. Silence at a narration window edge is a
  // natural pause (low). Silence fully inside a narration window is an
  // unnatural gap (medium/high) and the revision target.
  const scheduled = audioTracks.flatMap((track) => (track.endMs ? [{ start: track.startMs, end: track.endMs }] : []));
  const planned = input.plannedSilence ?? [];
  const narration = input.narrationWindows ?? [];
  for (const segment of analysis.silenceSegments) {
    if (segment.durationMs < minSilenceMs) continue;
    const inPlannedSilence = planned.some((window) => segment.startMs >= window.startMs - 150 && segment.endMs <= window.endMs + 150);
    if (inPlannedSilence) continue;
    const overlaps = scheduled.some((range) => segment.startMs < range.end && segment.endMs > range.start);
    if (!overlaps) continue;
    const nearNarrationEdge = narration.some(
      (window) => Math.abs(segment.startMs - window.startMs) <= 600 || Math.abs(segment.endMs - window.endMs) <= 600,
    );
    const fullyInsideNarration = narration.some((window) => segment.startMs >= window.startMs + 250 && segment.endMs <= window.endMs - 250);
    const severity: QualityIssue['severity'] = segment.durationMs >= 2000 ? 'high' : segment.durationMs >= 800 ? 'medium' : 'low';
    if (nearNarrationEdge && !fullyInsideNarration && segment.durationMs < 2000) {
      issues.push({
        ...issue('audio', 'low', segment.startMs, segment.endMs, 'Natural speech pause at a narration boundary',
          'silence ' + segment.durationMs + 'ms at ' + segment.startMs + '-' + segment.endMs + 'ms',
          'pauses between narration segments are part of the delivery rhythm',
          'a pause sits at a narration window edge',
          'no action: record it as an intentional pause', 0.85),
        rootCause: 'the narrator pauses between sentences or the edit spaces scenes with silence',
        expectedImprovement: 'no change required; pause stays at low severity when it stays under 2s',
      });
      continue;
    }
    issues.push({
      ...issue('audio', severity, segment.startMs, segment.endMs, 'Unexpected silence inside scheduled audio',
        'silence ' + segment.durationMs + 'ms at ' + segment.startMs + '-' + segment.endMs + 'ms',
        'scheduled audio tracks should carry sound throughout their range',
        'the mix is silent in a scheduled region',
        'check the audio track source and the mix for the affected region', 0.9),
      rootCause: fullyInsideNarration
        ? 'a gap in the narration or a missing bed leaves an unnatural hole mid-sentence'
        : 'the audio track has no signal in this scheduled region',
      expectedImprovement: 'the region carries narration or a bed, eliminating the hole',
    });
  }

  // Narration dominance: when a voiceover is planned, the mix must carry
  // audible narration energy (the narration is the primary track).
  if (hasVoiceover && probeAudio && analysis.levels.maxVolumeDb !== null && analysis.levels.maxVolumeDb < -35) {
    issues.push({
      ...issue('audio', 'medium', 0, expectedDurationMs, 'Narration buried in the mix',
        'max volume ' + analysis.levels.maxVolumeDb + ' dB with a planned voiceover',
        'narration should remain the dominant element of the mix',
        'the strongest signal in the mix is very quiet, so the narration cannot dominate',
        'raise narration level or duck the bed underneath it', 0.8),
      rootCause: 'the narration or the overall mix level is too low',
      expectedImprovement: 'max mix level rises above -35 dB with the narration audible',
    });
  }

  // Excessive total silence.
  const totalSilenceMs = analysis.silenceSegments.reduce((sum, segment) => sum + segment.durationMs, 0);
  if (expectedDurationMs > 0 && totalSilenceMs / expectedDurationMs > 0.35 && hasAnyAudio) {
    issues.push(
      issue('audio', 'high', 0, expectedDurationMs, 'Excessive silence in the mix',
        totalSilenceMs + 'ms silent out of ' + expectedDurationMs + 'ms',
        'silence should not dominate a voiced video',
        'more than 35% of the runtime is silent',
        'fill dead regions or re-time the audio tracks', 0.85),
    );
  }

  // Duration mismatch between audio stream and plan.
  if (probeAudio && expectedDurationMs > 0) {
    const tolerance = Math.max(500, expectedDurationMs * 0.05);
    if (Math.abs(analysis.probe.durationMs - expectedDurationMs) > tolerance) {
      issues.push(
        issue('audio', 'medium', 0, expectedDurationMs, 'Audio duration does not match the planned duration',
          'probed ' + analysis.probe.durationMs + 'ms, planned ' + expectedDurationMs + 'ms',
          'the rendered duration should match the approved plan',
          'the file duration diverges from the plan',
          'verify the render inputs and re-render', 0.8),
      );
    }
  }

  return issues;
}

export function resetAudioQaCounter(): void {
  counter = 0;
}
