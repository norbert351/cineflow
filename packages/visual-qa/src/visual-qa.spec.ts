import { describe, expect, it } from 'vitest';
import type { AnalysisContext } from '@cineflow/video-analysis';
import { analyzeVisual, resetVisualQaCounter } from './visual-qa.js';

function context(overrides: Partial<AnalysisContext> = {}): AnalysisContext {
  return {
    probe: { container: 'mp4', durationMs: 4000, sizeBytes: 1000, bitrateBps: 1000, videoStream: { codec: 'h264', width: 160, height: 90, fps: 24 }, audioStream: undefined },
    blackSegments: [], frozenSegments: [], sceneChangesSec: [1, 2], frameHashes: [], repeatedRanges: [],
    silenceSegments: [], levels: { meanVolumeDb: -20, maxVolumeDb: -10, rmsDb: -21, peakDb: -9, clipping: false, channels: 0 },
    decodeErrors: { errorCount: 0, sampleErrors: [] },
    ...overrides,
  };
}

const scenes = [
  { sceneId: 'sc1', startMs: 0, endMs: 2000, assetRefs: ['a1'] },
  { sceneId: 'sc2', startMs: 2000, endMs: 4000, assetRefs: ['a2'] },
];

describe('visual-qa', () => {
  it('flags missing video as critical', () => {
    resetVisualQaCounter();
    const issues = analyzeVisual({ analysis: context({ probe: { ...context().probe, videoStream: undefined } }), scenes, plannedSceneBoundariesMs: [2000], expectedDurationMs: 4000 });
    expect(issues.some((issue) => issue.severity === 'critical')).toBe(true);
  });

  it('flags unexpected black sections', () => {
    resetVisualQaCounter();
    const issues = analyzeVisual({ analysis: context({ blackSegments: [{ startMs: 500, endMs: 2000, durationMs: 1500 }] }), scenes, plannedSceneBoundariesMs: [2000], expectedDurationMs: 4000 });
    expect(issues.some((issue) => issue.description.includes('black'))).toBe(true);
  });

  it('does not flag black inside a planned dip-to-black window', () => {
    resetVisualQaCounter();
    const issues = analyzeVisual({ analysis: context({ blackSegments: [{ startMs: 1900, endMs: 2100, durationMs: 200 }] }), scenes, plannedSceneBoundariesMs: [2000], expectedDurationMs: 4000, intentionalBlackMs: [{ startMs: 1800, endMs: 2200 }] });
    expect(issues.some((issue) => issue.description.includes('black'))).toBe(false);
  });

  it('flags repeated footage', () => {
    resetVisualQaCounter();
    const issues = analyzeVisual({ analysis: context({ repeatedRanges: [{ hash: 'h', timeMs: 0, durationMs: 1000, occurrences: 2 }, { hash: 'h', timeMs: 2000, durationMs: 1000, occurrences: 2 }] }), scenes, plannedSceneBoundariesMs: [2000], expectedDurationMs: 4000 });
    expect(issues.some((issue) => issue.description.includes('Repeated footage'))).toBe(true);
  });

  it('flags an unexpected aspect ratio', () => {
    resetVisualQaCounter();
    const issues = analyzeVisual({ analysis: context({ probe: { ...context().probe, videoStream: { codec: 'h264', width: 160, height: 160, fps: 24 } } }), scenes, plannedSceneBoundariesMs: [2000], expectedDurationMs: 4000 });
    expect(issues.some((issue) => issue.description.includes('aspect'))).toBe(true);
  });
});
