import { describe, expect, it } from 'vitest';
import { analyzeNarrationArtifact, resetNarrationArtifactQaCounter } from './artifact.js';
import type { NarrationArtifactLike } from './artifact.js';

function artifact(overrides: Partial<NarrationArtifactLike> = {}): NarrationArtifactLike {
  return {
    artifactId: 'abc123',
    audio: new Uint8Array([1, 2, 3, 4]),
    durationMs: 5000,
    sampleRate: 44100,
    channels: 1,
    transcript: 'Deep water hides strange lights.',
    ...overrides,
  };
}

describe('analyzeNarrationArtifact', () => {
  it('passes a valid artifact with truthful timing', () => {
    const result = analyzeNarrationArtifact({ artifact: artifact() });
    expect(result.passed).toBe(true);
    expect(result.issues).toHaveLength(0);
    expect(result.metrics.durationMs).toBe(5000);
  });

  it('flags missing or empty audio as critical', () => {
    const result = analyzeNarrationArtifact({ artifact: artifact({ audio: new Uint8Array(0) }) });
    expect(result.passed).toBe(false);
    expect(result.issues.some((issue) => issue.severity === 'critical' && issue.description.includes('missing or empty'))).toBe(true);
  });

  it('flags missing duration as critical (timing authority)', () => {
    const result = analyzeNarrationArtifact({ artifact: artifact({ durationMs: undefined }) });
    expect(result.passed).toBe(false);
    expect(result.issues.some((issue) => issue.description.includes('no measured duration'))).toBe(true);
  });

  it('flags zero duration as critical', () => {
    const result = analyzeNarrationArtifact({ artifact: artifact({ durationMs: 0 }) });
    expect(result.passed).toBe(false);
  });

  it('flags decode failure as critical', () => {
    const result = analyzeNarrationArtifact({ artifact: artifact(), probe: { decodeOk: false } });
    expect(result.passed).toBe(false);
    expect(result.issues.some((issue) => issue.description.includes('fails to decode'))).toBe(true);
  });

  it('flags unusual sample rate as a warning', () => {
    const result = analyzeNarrationArtifact({ artifact: artifact({ sampleRate: 12345 }) });
    expect(result.issues.some((issue) => issue.description.includes('sample rate'))).toBe(true);
  });

  it('flags unusual channel count as a warning', () => {
    const result = analyzeNarrationArtifact({ artifact: artifact({ channels: 3 }) });
    expect(result.issues.some((issue) => issue.description.includes('channel count'))).toBe(true);
  });

  it('flags clipping as high severity', () => {
    const result = analyzeNarrationArtifact({ artifact: artifact(), probe: { decodeOk: true, clipping: true } });
    expect(result.issues.some((issue) => issue.description.includes('clips'))).toBe(true);
  });

  it('flags silence-only narration (rms below floor)', () => {
    const result = analyzeNarrationArtifact({ artifact: artifact(), probe: { decodeOk: true, rmsDb: -60 } });
    expect(result.issues.some((issue) => issue.description.includes('effectively silent'))).toBe(true);
  });

  it('flags long internal silence gaps', () => {
    const result = analyzeNarrationArtifact({
      artifact: artifact({ durationMs: 10000 }),
      probe: { decodeOk: true, silenceSegmentsMs: [{ startMs: 3000, endMs: 4500 }] },
    });
    expect(result.issues.some((issue) => issue.description.includes('Unexpected silence inside narration'))).toBe(true);
  });

  it('does not flag short natural pauses', () => {
    const result = analyzeNarrationArtifact({
      artifact: artifact({ durationMs: 10000 }),
      probe: { decodeOk: true, silenceSegmentsMs: [{ startMs: 3000, endMs: 3300 }] },
    });
    expect(result.issues.some((issue) => issue.description.includes('Unexpected silence'))).toBe(false);
  });

  it('flags narration ending before the audio does', () => {
    const result = analyzeNarrationArtifact({
      artifact: artifact({
        durationMs: 10000,
        timestamps: [{ startMs: 0, endMs: 4000 }],
      }),
    });
    expect(result.issues.some((issue) => issue.description.includes('ends before the audio'))).toBe(true);
  });

  it('flags overlapping timestamps as transcript misalignment', () => {
    const result = analyzeNarrationArtifact({
      artifact: artifact({
        timestamps: [
          { startMs: 0, endMs: 3000 },
          { startMs: 2500, endMs: 5000 },
        ],
      }),
    });
    expect(result.issues.some((issue) => issue.description.includes('Overlapping narration timestamps'))).toBe(true);
  });

  it('passes with correct timestamp alignment', () => {
    const result = analyzeNarrationArtifact({
      artifact: artifact({
        durationMs: 10000,
        timestamps: [
          { startMs: 0, endMs: 4500 },
          { startMs: 4500, endMs: 9500 },
        ],
      }),
    });
    expect(result.passed).toBe(true);
    expect(result.metrics.timestamps).toBe(2);
  });

  it('exposes measured metrics for downstream reporting', () => {
    const result = analyzeNarrationArtifact({
      artifact: artifact({ sampleRate: 48000, channels: 2, durationMs: 8200 }),
      probe: { decodeOk: true, rmsDb: -18.5, clipping: false },
    });
    expect(result.metrics).toMatchObject({ durationMs: 8200, sampleRate: 48000, channels: 2, rmsDb: -18.5, clipping: false });
  });

  it('is deterministic given identical input', () => {
    resetNarrationArtifactQaCounter();
    const first = analyzeNarrationArtifact({ artifact: artifact() });
    const second = analyzeNarrationArtifact({ artifact: artifact() });
    expect(first.issues).toEqual(second.issues);
  });
});
