import { describe, expect, it } from 'vitest';
import { analyzeCaptions, resetCaptionQaCounter } from './caption-qa.js';

const narration = [{ sentenceId: 's1', text: 'Hello world', startMs: 0, endMs: 2000, sceneId: 'sc1' }];
const captions = [{ id: 'c1', text: 'Hello world', startMs: 0, endMs: 2000, sceneId: 'sc1' }];

describe('caption-qa', () => {
  it('flags a narration sentence without a caption', () => {
    resetCaptionQaCounter();
    const issues = analyzeCaptions({ captionsEnabled: true, captions: [], narration, maxCharsPerLine: 42, resolution: { width: 1920, height: 1080 } });
    expect(issues.some((issue) => issue.description.includes('Missing caption'))).toBe(true);
  });

  it('flags a caption without narration', () => {
    resetCaptionQaCounter();
    const issues = analyzeCaptions({ captionsEnabled: true, captions: [{ id: 'c1', text: 'Extra', startMs: 3000, endMs: 4000 }], narration, maxCharsPerLine: 42, resolution: { width: 1920, height: 1080 } });
    expect(issues.some((issue) => issue.description.includes('without narration'))).toBe(true);
  });

  it('flags caption timing offset beyond 600ms', () => {
    resetCaptionQaCounter();
    const issues = analyzeCaptions({ captionsEnabled: true, captions: [{ id: 'c1', text: 'Hello world', startMs: 1200, endMs: 3200 }], narration, maxCharsPerLine: 42, resolution: { width: 1920, height: 1080 } });
    expect(issues.some((issue) => issue.description.includes('timing offset'))).toBe(true);
  });

  it('flags caption line overflow', () => {
    resetCaptionQaCounter();
    const issues = analyzeCaptions({ captionsEnabled: true, captions: [{ id: 'c1', text: 'This caption line is far too long for the budget', startMs: 0, endMs: 2000 }], narration, maxCharsPerLine: 20, resolution: { width: 1920, height: 1080 } });
    expect(issues.some((issue) => issue.description.includes('overflow'))).toBe(true);
  });

  it('flags captions missing from the render when the band is dark', () => {
    resetCaptionQaCounter();
    const issues = analyzeCaptions({ captionsEnabled: true, captions, narration, maxCharsPerLine: 42, resolution: { width: 1920, height: 1080 }, captionBandActivity: [10, 12, 8] });
    expect(issues.some((issue) => issue.description.includes('missing from the render'))).toBe(true);
  });

  it('accepts a clean caption plan', () => {
    resetCaptionQaCounter();
    const issues = analyzeCaptions({ captionsEnabled: true, captions, narration, maxCharsPerLine: 42, resolution: { width: 1920, height: 1080 }, captionBandActivity: [200, 180, 220] });
    expect(issues).toEqual([]);
  });
});
