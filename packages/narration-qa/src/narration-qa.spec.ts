import { describe, expect, it } from 'vitest';
import type { AnalysisContext } from '@cineflow/video-analysis';
import { analyzeNarration, resetNarrationQaCounter } from './narration-qa.js';

function context(overrides: Partial<AnalysisContext> = {}): AnalysisContext {
  return {
    probe: { container: 'mp4', durationMs: 4000, sizeBytes: 1000, bitrateBps: 1000, videoStream: { codec: 'h264', width: 160, height: 90, fps: 24 }, audioStream: undefined },
    blackSegments: [], frozenSegments: [], sceneChangesSec: [1, 2], frameHashes: [], repeatedRanges: [],
    silenceSegments: [], levels: { meanVolumeDb: -20, maxVolumeDb: -10, rmsDb: -21, peakDb: -9, clipping: false, channels: 0 },
    decodeErrors: { errorCount: 0, sampleErrors: [] },
    ...overrides,
  };
}

const narration = [
  { sentenceId: 's1', text: 'First sentence', startMs: 0, endMs: 2000, sceneId: 'sc1' },
  { sentenceId: 's2', text: 'Second sentence', startMs: 2000, endMs: 4000, sceneId: 'sc2' },
];

describe('narration-qa', () => {
  it('flags narration over black', () => {
    resetNarrationQaCounter();
    const issues = analyzeNarration({ analysis: context({ blackSegments: [{ startMs: 500, endMs: 1800, durationMs: 1300 }] }), narration, plannedSceneBoundariesMs: [2000] });
    expect(issues.some((issue) => issue.description.includes('over black'))).toBe(true);
  });

  it('flags narration over a frozen visual', () => {
    resetNarrationQaCounter();
    const issues = analyzeNarration({ analysis: context({ frozenSegments: [{ startMs: 100, endMs: 1900, durationMs: 1800 }] }), narration, plannedSceneBoundariesMs: [2000] });
    expect(issues.some((issue) => issue.description.includes('frozen'))).toBe(true);
  });

  it('flags overlapping narration segments', () => {
    resetNarrationQaCounter();
    const overlapping = [
      { sentenceId: 's1', text: 'A', startMs: 0, endMs: 2000, sceneId: 'sc1' },
      { sentenceId: 's2', text: 'B', startMs: 1500, endMs: 3000, sceneId: 'sc2' },
    ];
    const issues = analyzeNarration({ analysis: context(), narration: overlapping, plannedSceneBoundariesMs: [2000] });
    expect(issues.some((issue) => issue.description.includes('Overlapping'))).toBe(true);
  });

  it('accepts aligned narration', () => {
    resetNarrationQaCounter();
    const issues = analyzeNarration({ analysis: context({ sceneChangesSec: [1.5, 3] }), narration, plannedSceneBoundariesMs: [2000] });
    expect(issues).toEqual([]);
  });
});
