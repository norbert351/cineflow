import { describe, expect, it } from 'vitest';
import type { TimelinePlan } from '@cineflow/shared';
import { directTransitions, TRANSITION_DURATION_MS } from './transitions.js';

function plan(overrides: Partial<TimelinePlan> = {}): TimelinePlan {
  const base: TimelinePlan = {
    schemaVersion: '1.0.0',
    planId: 'timeline-1',
    scriptId: 'script-1',
    sourceRefs: { scenePlan: '1.0.0', visualPlan: '1.0.0' },
    metadata: { fps: 30, timecodeMode: 'non-drop-frame', vfrAware: false, timebase: 'milliseconds', resolution: { width: 1920, height: 1080 }, aspectRatio: '16:9', durationMs: 32000 },
    tracks: [{ id: 'video-1', kind: 'video', name: 'Video 1', index: 0, visible: true, locked: false, muted: false }],
    layers: [],
    regions: [
      { id: 'region-sc1', kind: 'scene', startMs: 800, endMs: 10800, sceneId: 'sc1', assetRefs: ['pexels:a1'], label: '' },
      { id: 'region-sc2', kind: 'scene', startMs: 10800, endMs: 20800, sceneId: 'sc2', assetRefs: ['pexels:a2'], label: '' },
      { id: 'region-sc3', kind: 'scene', startMs: 20800, endMs: 30800, sceneId: 'sc3', assetRefs: ['pexels:a3'], label: '' },
    ],
    cuePoints: [],
    transitions: [
      { id: 'tr-1', fromSceneId: 'sc1', toSceneId: 'sc2', type: 'hard-cut', durationMs: 0, boundaryMs: 10800, overlapMs: 0 },
      { id: 'tr-2', fromSceneId: 'sc2', toSceneId: 'sc3', type: 'hard-cut', durationMs: 0, boundaryMs: 20800, overlapMs: 0 },
    ],
    effects: [],
    captions: { enabled: true, style: 'bottom-center', maxCharsPerLine: 42, entries: [] },
    graphics: { entries: [] },
    synchronization: {
      narration: [
        { sentenceId: 'c1:s0', chapterId: 'chapter-1', sceneId: 'sc1', text: 'The deep ocean hides many secrets.', startMs: 800, endMs: 5000, wpm: 150 },
        { sentenceId: 'c2:s0', chapterId: 'chapter-2', sceneId: 'sc2', text: 'Trenches carve the seafloor.', startMs: 10800, endMs: 15000, wpm: 150 },
        { sentenceId: 'c2:s1', chapterId: 'chapter-2', sceneId: 'sc3', text: 'Pressure crushes everything.', startMs: 20800, endMs: 25000, wpm: 150 },
      ],
      music: [],
      sfx: [],
      silence: [],
      transitions: [],
    },
    validation: { passed: true, issues: [] },
    confidence: { overall: 0.9, scores: { synchronization: 0.9, continuity: 0.9, timelineEfficiency: 0.9, captionTiming: 0.9, graphicTiming: 0.9, visualRhythm: 0.9, audioRhythm: 0.9, scenePacing: 0.9, completeness: 0.9 }, revision: 0 },
  };
  return { ...base, ...overrides };
}

describe('directTransitions', () => {
  it('defaults to hard cuts within continuous narration', () => {
    const map = directTransitions(plan());
    expect(map.entries).toHaveLength(2);
    const withinChapter = map.entries.find((entry) => entry.fromSceneId === 'sc2' && entry.toSceneId === 'sc3')!;
    expect(withinChapter.type).toBe('hard-cut');
    expect(withinChapter.durationMs).toBe(0);
  });

  it('uses a dissolve at chapter boundaries', () => {
    const map = directTransitions(plan());
    const boundary = map.entries.find((entry) => entry.fromSceneId === 'sc1' && entry.toSceneId === 'sc2')!;
    expect(boundary.type).toBe('cross-dissolve');
    expect(boundary.durationMs).toBe(TRANSITION_DURATION_MS['cross-dissolve']);
    expect(boundary.reason).toContain('chapter');
  });

  it('keeps a motion-aligned scheduled whip', () => {
    const timeline = plan({
      effects: [
        { id: 'e1', kind: 'zoom', sceneId: 'sc2', startMs: 10800, endMs: 20800, params: {}, keyframes: [], priority: 1 },
        { id: 'e2', kind: 'pan', sceneId: 'sc3', startMs: 20800, endMs: 30800, params: {}, keyframes: [], priority: 1 },
      ],
      transitions: [
        { id: 'tr-1', fromSceneId: 'sc1', toSceneId: 'sc2', type: 'hard-cut', durationMs: 0, boundaryMs: 10800, overlapMs: 0 },
        { id: 'tr-2', fromSceneId: 'sc2', toSceneId: 'sc3', type: 'whip', durationMs: 400, boundaryMs: 20800, overlapMs: 400 },
      ],
    });
    const map = directTransitions(timeline);
    const whip = map.entries.find((entry) => entry.fromSceneId === 'sc2')!;
    expect(whip.type).toBe('whip');
  });

  it('alternates repeated non-cut patterns', () => {
    const regions = [0, 1, 2, 3, 4].map((i) => ({
      id: `region-sc${i + 1}`,
      kind: 'scene' as const,
      startMs: 800 + i * 10000,
      endMs: 800 + (i + 1) * 10000,
      sceneId: `sc${i + 1}`,
      assetRefs: [],
      label: '',
    }));
    const narration = [1, 2, 3, 4, 5].map((i) => ({
      sentenceId: `c${i}:s0`,
      chapterId: `chapter-${i}`,
      sceneId: `sc${i}`,
      text: `Sentence number ${i} here.`,
      startMs: 800 + (i - 1) * 10000,
      endMs: 800 + (i - 1) * 10000 + 5000,
      wpm: 150,
    }));
    const timeline = plan({
      regions,
      metadata: { ...plan().metadata, durationMs: 50800 },
      transitions: regions.slice(1).map((region, i) => ({
        id: `tr-${i}`,
        fromSceneId: regions[i]!.sceneId,
        toSceneId: region.sceneId,
        type: 'fade' as const,
        durationMs: 500,
        boundaryMs: region.startMs,
        overlapMs: 500,
      })),
      synchronization: { ...plan().synchronization, narration: narration as TimelinePlan['synchronization']['narration'] },
    });
    const map = directTransitions(timeline);
    const nonCut = map.entries.filter((entry) => entry.type !== 'hard-cut');
    expect(nonCut.length).toBeGreaterThan(0);
    const types = nonCut.map((entry) => entry.type);
    expect(new Set(types).size).toBeGreaterThan(1);
  });

  it('issues one decision per boundary', () => {
    const map = directTransitions(plan());
    expect(map.entries).toHaveLength(2);
    for (const entry of map.entries) {
      expect(entry.transitionId).toMatch(/^transition-/);
      expect(entry.confidence).toBeGreaterThanOrEqual(0.5);
      expect(entry.patternVariant).toBeGreaterThanOrEqual(0);
    }
  });
});
