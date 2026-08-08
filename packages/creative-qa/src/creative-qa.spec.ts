import { describe, expect, it } from 'vitest';
import type { AnalysisContext } from '@cineflow/video-analysis';
import { analyzeCreative, resetCreativeQaCounter } from './creative-qa.js';

function context(overrides: Partial<AnalysisContext> = {}): AnalysisContext {
  return {
    probe: { container: 'mp4', durationMs: 8000, sizeBytes: 1000, bitrateBps: 1000, videoStream: { codec: 'h264', width: 160, height: 90, fps: 24 }, audioStream: undefined },
    blackSegments: [], frozenSegments: [], sceneChangesSec: [], frameHashes: [], repeatedRanges: [],
    silenceSegments: [], levels: { meanVolumeDb: -20, maxVolumeDb: -10, rmsDb: -21, peakDb: -9, clipping: false, channels: 0 },
    decodeErrors: { errorCount: 0, sampleErrors: [] },
    ...overrides,
  };
}

const scenes = [
  { sceneId: 'sc1', startMs: 0, endMs: 4000, assetRefs: ['a1'] },
  { sceneId: 'sc2', startMs: 4000, endMs: 8000, assetRefs: ['a2'] },
];

describe('creative-qa', () => {
  it('flags a weak opening with no early visual change', () => {
    resetCreativeQaCounter();
    const issues = analyzeCreative({ analysis: context(), scenes, expectedDurationMs: 8000, openingChangeMs: 2500 });
    expect(issues.some((issue) => issue.description.includes('Weak opening'))).toBe(true);
  });

  it('flags a missing scene change between distinct scenes', () => {
    resetCreativeQaCounter();
    const issues = analyzeCreative({ analysis: context({ sceneChangesSec: [] }), scenes, expectedDurationMs: 8000, openingChangeMs: 2500 });
    expect(issues.some((issue) => issue.description.includes('Missing scene change'))).toBe(true);
  });

  it('flags a dragging ending', () => {
    resetCreativeQaCounter();
    const issues = analyzeCreative({ analysis: context({ sceneChangesSec: [1, 4] }), scenes: [{ sceneId: 'sc1', startMs: 0, endMs: 1000, assetRefs: ['a1'] }, { sceneId: 'sc2', startMs: 1000, endMs: 8000, assetRefs: ['a2'] }], expectedDurationMs: 8000, openingChangeMs: 2500, maxFinalSceneMs: 3000 });
    expect(issues.some((issue) => issue.description.includes('Ending drags'))).toBe(true);
  });

  it('accepts a well-paced render', () => {
    resetCreativeQaCounter();
    const issues = analyzeCreative({ analysis: context({ sceneChangesSec: [1, 4] }), scenes, expectedDurationMs: 8000, openingChangeMs: 2500, maxFinalSceneMs: 6000 });
    expect(issues.some((issue) => issue.severity === 'high')).toBe(false);
  });
});
