import { describe, expect, it } from 'vitest';
import type { AnalysisContext } from '@cineflow/video-analysis';
import { analyzeAudio, resetAudioQaCounter } from './audio-qa.js';

function context(overrides: Partial<AnalysisContext> = {}): AnalysisContext {
  return {
    probe: { container: 'mp4', durationMs: 4000, sizeBytes: 1000, bitrateBps: 1000, videoStream: { codec: 'h264', width: 160, height: 90, fps: 24 }, audioStream: { codec: 'aac', channels: 2, sampleRate: 48000 } },
    blackSegments: [], frozenSegments: [], sceneChangesSec: [1, 2], frameHashes: [], repeatedRanges: [],
    silenceSegments: [], levels: { meanVolumeDb: -20, maxVolumeDb: -10, rmsDb: -21, peakDb: -9, clipping: false, channels: 2 },
    decodeErrors: { errorCount: 0, sampleErrors: [] },
    ...overrides,
  };
}

describe('audio-qa', () => {
  it('flags a missing audio stream as critical when the plan requires audio', () => {
    resetAudioQaCounter();
    const issues = analyzeAudio({ analysis: context({ probe: { ...context().probe, audioStream: undefined } }), audioTracks: [{ id: 'vo', kind: 'voiceover', startMs: 0, endMs: 4000 }], expectedDurationMs: 4000 });
    expect(issues.some((issue) => issue.severity === 'critical' && issue.category === 'audio')).toBe(true);
  });

  it('flags clipping as critical', () => {
    resetAudioQaCounter();
    const issues = analyzeAudio({ analysis: context({ levels: { meanVolumeDb: -3, maxVolumeDb: 0, rmsDb: -4, peakDb: 1.5, clipping: true, channels: 2 } }), audioTracks: [{ id: 'vo', kind: 'voiceover', startMs: 0, endMs: 4000 }], expectedDurationMs: 4000 });
    expect(issues.some((issue) => issue.description.includes('clipping'))).toBe(true);
  });

  it('flags unexpected silence inside scheduled audio', () => {
    resetAudioQaCounter();
    const issues = analyzeAudio({ analysis: context({ silenceSegments: [{ startMs: 1000, endMs: 3500, durationMs: 2500 }] }), audioTracks: [{ id: 'vo', kind: 'voiceover', startMs: 0, endMs: 4000 }], expectedDurationMs: 4000 });
    expect(issues.some((issue) => issue.description.includes('silence') && issue.severity === 'high')).toBe(true);
  });

  it('produces no issues for a healthy mix', () => {
    resetAudioQaCounter();
    const issues = analyzeAudio({ analysis: context(), audioTracks: [{ id: 'vo', kind: 'voiceover', startMs: 0, endMs: 4000 }], expectedDurationMs: 4000 });
    expect(issues).toEqual([]);
  });
});
