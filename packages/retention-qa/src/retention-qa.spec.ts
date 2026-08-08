import { describe, expect, it } from 'vitest';
import type { AnalysisContext } from '@cineflow/video-analysis';
import { analyzeRetention, resetRetentionQaCounter } from './retention-qa.js';

function context(overrides: Partial<AnalysisContext> = {}): AnalysisContext {
  return {
    probe: { container: 'mp4', durationMs: 8000, sizeBytes: 1000, bitrateBps: 1000, videoStream: { codec: 'h264', width: 160, height: 90, fps: 24 }, audioStream: undefined },
    blackSegments: [], frozenSegments: [], sceneChangesSec: [1, 3, 5], frameHashes: [], repeatedRanges: [],
    silenceSegments: [], levels: { meanVolumeDb: -20, maxVolumeDb: -10, rmsDb: -21, peakDb: -9, clipping: false, channels: 0 },
    decodeErrors: { errorCount: 0, sampleErrors: [] },
    ...overrides,
  };
}

describe('retention-qa', () => {
  it('flags a long static sequence', () => {
    resetRetentionQaCounter();
    const issues = analyzeRetention({ analysis: context({ repeatedRanges: [{ hash: 'h', timeMs: 1000, durationMs: 5000, occurrences: 1 }] }), expectedDurationMs: 8000, maxStaticVisualMs: 4000 });
    expect(issues.some((issue) => issue.description.includes('Long static'))).toBe(true);
  });

  it('flags a slow opening', () => {
    resetRetentionQaCounter();
    const issues = analyzeRetention({ analysis: context({ sceneChangesSec: [] }), expectedDurationMs: 8000, openingChangeMs: 2500 });
    expect(issues.some((issue) => issue.description.includes('Slow opening'))).toBe(true);
  });

  it('flags a dead section that is silent and static', () => {
    resetRetentionQaCounter();
    const issues = analyzeRetention({ analysis: context({ silenceSegments: [{ startMs: 1000, endMs: 5000, durationMs: 4000 }], frozenSegments: [{ startMs: 1000, endMs: 5000, durationMs: 4000 }] }), expectedDurationMs: 8000 });
    expect(issues.some((issue) => issue.description.includes('Dead section'))).toBe(true);
  });

  it('flags repeated footage as a retention drag', () => {
    resetRetentionQaCounter();
    const issues = analyzeRetention({ analysis: context({ repeatedRanges: [{ hash: 'h', timeMs: 0, durationMs: 1000, occurrences: 2 }, { hash: 'h', timeMs: 3000, durationMs: 1000, occurrences: 2 }] }), expectedDurationMs: 8000 });
    expect(issues.some((issue) => issue.description.includes('Repeated visual'))).toBe(true);
  });

  it('accepts a healthy video', () => {
    resetRetentionQaCounter();
    const issues = analyzeRetention({ analysis: context(), expectedDurationMs: 8000 });
    expect(issues).toEqual([]);
  });
});
