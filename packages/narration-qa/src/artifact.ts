import type { QualityIssue } from '@cineflow/shared';

/**
 * Narration artifact QA. Runs on the TTS output BEFORE the editor consumes
 * it. A failed narration artifact must block rendering: the narration is the
 * timing authority, so garbage audio must never reach the timeline.
 *
 * Input is structural (duck-typed NarrationAudio) so the QA module stays
 * provider-agnostic. Probe data comes from ffprobe (see @cineflow/ffmpeg
 * probeMedia) and is optional; checks that need it are skipped when absent.
 */

export interface NarrationArtifactLike {
  artifactId?: string;
  audio?: Uint8Array | ArrayBuffer | Buffer;
  durationMs?: number;
  sampleRate?: number;
  channels?: number;
  transcript?: string;
  timestamps?: Array<{ startMs: number; endMs: number; token?: string }>;
}

export interface NarrationProbe {
  /** True when the file decodes cleanly (ffprobe succeeded). */
  decodeOk: boolean;
  durationMs?: number;
  sampleRate?: number;
  channels?: number;
  /** True when samples exceed full scale. */
  clipping?: boolean;
  /** Peak RMS in dBFS, e.g. -18.5 */
  rmsDb?: number;
  /** Silence segments in ms. */
  silenceSegmentsMs?: Array<{ startMs: number; endMs: number }>;
}

export interface NarrationArtifactQaInput {
  artifact: NarrationArtifactLike;
  probe?: NarrationProbe;
}

export interface NarrationArtifactQaResult {
  passed: boolean;
  issues: QualityIssue[];
  metrics: {
    durationMs?: number;
    sampleRate?: number;
    channels?: number;
    rmsDb?: number;
    clipping?: boolean;
    timestamps: number;
  };
}

const VALID_SAMPLE_RATES = [8000, 11025, 16000, 22050, 24000, 32000, 44100, 48000, 88200, 96000, 192000];
const VALID_CHANNELS = [1, 2, 4, 6, 8];

let counter = 0;

function issue(startMs: number, endMs: number, description: string, detail: string, recommendedAction: string, severity: QualityIssue['severity'], confidence: number): QualityIssue {
  counter += 1;
  return {
    issueId: `narration-artifact-${counter}`,
    category: 'narration',
    severity,
    startMs,
    endMs,
    description,
    evidence: { method: 'narration-artifact-analysis', detail },
    expectedBehavior: 'the narration artifact is valid audio with truthful timing',
    actualBehavior: detail,
    source: 'narration-artifact-qa',
    confidence,
    recommendedAction,
  };
}

export function analyzeNarrationArtifact(input: NarrationArtifactQaInput): NarrationArtifactQaResult {
  const { artifact, probe } = input;
  const issues: QualityIssue[] = [];

  // 1. Audio exists and is non-empty.
  const byteLength = artifact.audio ? (artifact.audio as { byteLength?: number }).byteLength ?? 0 : 0;
  if (!artifact.audio || byteLength === 0) {
    issues.push(issue(0, 0, 'Narration audio is missing or empty', 'TTS returned no audio bytes', 'regenerate the narration', 'critical', 0.99));
  }

  // 2. Duration is present and positive. The editor trusts this value.
  if (artifact.durationMs === undefined || artifact.durationMs <= 0) {
    issues.push(issue(0, 0, 'Narration has no measured duration', 'durationMs is missing or non-positive', 'regenerate and measure the audio with the TTS engine or ffprobe', 'critical', 0.98));
  }

  // 3. Decode succeeds (probe only).
  if (probe && !probe.decodeOk) {
    issues.push(issue(0, artifact.durationMs ?? 0, 'Narration audio fails to decode', 'ffprobe could not decode the artifact', 'regenerate the narration', 'critical', 0.99));
  }

  // 4. Sample rate valid (probe or artifact metadata).
  const sampleRate = probe?.sampleRate ?? artifact.sampleRate;
  if (sampleRate !== undefined && !VALID_SAMPLE_RATES.includes(sampleRate)) {
    issues.push(issue(0, artifact.durationMs ?? 0, `Unusual sample rate ${sampleRate} Hz`, 'sample rate is not a standard value', 'verify the TTS output format', 'medium', 0.7));
  }

  // 5. Channels valid.
  const channels = probe?.channels ?? artifact.channels;
  if (channels !== undefined && !VALID_CHANNELS.includes(channels)) {
    issues.push(issue(0, artifact.durationMs ?? 0, `Unusual channel count ${channels}`, 'channel count is not a standard value', 'verify the TTS output format', 'medium', 0.7));
  }

  // 6. Clipping (probe only).
  if (probe?.clipping) {
    issues.push(issue(0, artifact.durationMs ?? 0, 'Narration audio clips', 'samples exceed full scale', 'normalize the narration level', 'high', 0.9));
  }

  // 7. Loudness floor: narration must carry energy (probe only).
  if (probe?.rmsDb !== undefined && probe.rmsDb < -50) {
    issues.push(issue(0, artifact.durationMs ?? 0, 'Narration is effectively silent', `RMS ${probe.rmsDb.toFixed(1)} dBFS`, 'regenerate or normalize the narration', 'high', 0.9));
  }

  // 8. Unexpected gaps inside the narration (probe only): a pause fully
  //    inside the artifact is an unnatural hole.
  if (probe?.silenceSegmentsMs && artifact.durationMs) {
    for (const segment of probe.silenceSegmentsMs) {
      const silenceMs = segment.endMs - segment.startMs;
      if (silenceMs >= 1000) {
        issues.push(issue(segment.startMs, segment.endMs, `Unexpected silence inside narration (${silenceMs}ms)`, `silence ${segment.startMs}-${segment.endMs}ms`, 'regenerate the segment or check the TTS engine', 'medium', 0.8));
      }
    }
  }

  // 9. Narration ending: the last timestamp must reach near the audio end
  //    when timestamps exist.
  const timestamps = artifact.timestamps ?? [];
  if (timestamps.length > 0 && artifact.durationMs) {
    const lastEnd = Math.max(...timestamps.map((entry) => entry.endMs));
    if (lastEnd < artifact.durationMs * 0.85) {
      issues.push(issue(lastEnd, artifact.durationMs, 'Narration ends before the audio does', `last timestamp ends at ${lastEnd}ms of ${artifact.durationMs}ms`, 'verify the transcript alignment', 'medium', 0.75));
    }
  }

  // 10. Transcript alignment: timestamps must not overlap.
  const sorted = [...timestamps].sort((a, b) => a.startMs - b.startMs);
  for (let index = 1; index < sorted.length; index += 1) {
    if (sorted[index]!.startMs < sorted[index - 1]!.endMs) {
      issues.push(issue(sorted[index - 1]!.startMs, sorted[index]!.endMs, 'Overlapping narration timestamps', 'timestamps overlap, transcript alignment is invalid', 'regenerate with a TTS engine that reports timing', 'medium', 0.8));
      break;
    }
  }

  const critical = issues.some((item) => item.severity === 'critical');
  return {
    passed: issues.length === 0 || !critical,
    issues,
    metrics: {
      durationMs: artifact.durationMs,
      sampleRate,
      channels,
      rmsDb: probe?.rmsDb,
      clipping: probe?.clipping,
      timestamps: timestamps.length,
    },
  };
}

export function resetNarrationArtifactQaCounter(): void {
  counter = 0;
}
