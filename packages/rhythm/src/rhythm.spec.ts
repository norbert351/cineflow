import { describe, expect, it } from 'vitest';
import type { TimelinePlan } from '@cineflow/shared';
import { analyzeRhythm, recommendPacing, RAPID_CUT_THRESHOLD_MS } from './rhythm.js';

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
    transitions: [],
    effects: [],
    captions: { enabled: true, style: 'bottom-center', maxCharsPerLine: 42, entries: [] },
    graphics: { entries: [] },
    synchronization: {
      narration: [
        { sentenceId: 'c1:s0', chapterId: 'chapter-1', sceneId: 'sc1', text: 'The deep ocean hides many secrets.', startMs: 800, endMs: 5000, wpm: 150 },
        { sentenceId: 'c1:s1', chapterId: 'chapter-1', sceneId: 'sc1', text: 'Light fades quickly.', startMs: 5100, endMs: 7000, wpm: 150 },
        { sentenceId: 'c2:s0', chapterId: 'chapter-2', sceneId: 'sc2', text: 'Trenches carve the seafloor.', startMs: 10800, endMs: 15000, wpm: 150 },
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

describe('analyzeRhythm', () => {
  it('measures shot durations, cut frequency, and densities', () => {
    const rhythm = analyzeRhythm(plan());
    expect(rhythm.metrics.sceneCount).toBe(3);
    expect(rhythm.metrics.averageShotDurationMs).toBe(10000);
    expect(rhythm.metrics.shotDurationVarianceMs).toBe(0);
    expect(rhythm.metrics.cutFrequencyPerMin).toBeCloseTo(3.75, 1);
    expect(rhythm.metrics.narrationDensityWpm).toBeGreaterThan(0);
    expect(rhythm.metrics.informationDensity).toBeGreaterThan(0);
    expect(rhythm.metrics.emotionalIntensity).toBeGreaterThanOrEqual(0.4);
  });

  it('flags rapid cuts when shots are too short', () => {
    const regions = [800, 10800, 20800].map((start, i) => ({ id: `region-sc${i + 1}`, kind: 'scene' as const, startMs: start, endMs: start + 2000, sceneId: `sc${i + 1}`, assetRefs: [], label: '' }));
    const rhythm = analyzeRhythm(plan({ regions, metadata: { ...plan().metadata, durationMs: 12800 } }));
    expect(rhythm.metrics.averageShotDurationMs).toBe(2000);
    expect(rhythm.metrics.averageShotDurationMs).toBeLessThan(RAPID_CUT_THRESHOLD_MS);
    expect(rhythm.issues.some((issue) => issue.type === 'rapid-cuts')).toBe(true);
  });

  it('flags long static sequences without narration or effects', () => {
    const regions = [{ id: 'region-sc1', kind: 'scene' as const, startMs: 800, endMs: 20800, sceneId: 'sc1', assetRefs: ['pexels:a1'], label: '' }];
    const rhythm = analyzeRhythm(
      plan({
        regions,
        metadata: { ...plan().metadata, durationMs: 20800 },
        synchronization: { ...plan().synchronization, narration: [] },
      }),
    );
    expect(rhythm.issues.some((issue) => issue.type === 'long-static-sequence')).toBe(true);
  });

  it('flags repetitive sections for matching durations', () => {
    const rhythm = analyzeRhythm(plan());
    expect(rhythm.issues.some((issue) => issue.type === 'repetitive-section')).toBe(true);
  });

  it('flags abrupt pacing changes across a 4x shift', () => {
    const regions = [
      { id: 'region-sc1', kind: 'scene' as const, startMs: 800, endMs: 10800, sceneId: 'sc1', assetRefs: [], label: '' },
      { id: 'region-sc2', kind: 'scene' as const, startMs: 10800, endMs: 11800, sceneId: 'sc2', assetRefs: [], label: '' },
    ];
    const rhythm = analyzeRhythm(plan({ regions, metadata: { ...plan().metadata, durationMs: 11800 } }));
    expect(rhythm.issues.some((issue) => issue.type === 'abrupt-pacing-change')).toBe(true);
  });
});

describe('recommendPacing', () => {
  it('holds scenes driven by narration', () => {
    const directives = recommendPacing(plan(), analyzeRhythm(plan()));
    const sc1 = directives.find((directive) => directive.sceneId === 'sc1')!;
    expect(sc1.adjustment).toBe('hold');
  });

  it('shortens long static scenes without narration', () => {
    const regions = [
      { id: 'region-sc1', kind: 'scene' as const, startMs: 800, endMs: 20800, sceneId: 'sc1', assetRefs: ['pexels:a1'], label: '' },
    ];
    const timeline = plan({
      regions,
      metadata: { ...plan().metadata, durationMs: 20800 },
      synchronization: { ...plan().synchronization, narration: [] },
    });
    const rhythm = analyzeRhythm(timeline);
    const directives = recommendPacing(timeline, rhythm);
    const sc1 = directives.find((directive) => directive.sceneId === 'sc1')!;
    expect(sc1.adjustment).toBe('shorter');
    expect(sc1.targetMs).toBeLessThan(sc1.currentMs);
    expect(sc1.source).toContain('rhythm');
  });

  it('extends scenes after a rapid cut cluster', () => {
    const regions = [0, 1, 2].map((i) => ({ id: `region-sc${i + 1}`, kind: 'scene' as const, startMs: 800 + i * 2000, endMs: 800 + (i + 1) * 2000, sceneId: `sc${i + 1}`, assetRefs: [], label: '' }));
    regions[0] = { ...regions[0]!, startMs: 800, endMs: 2800 };
    const timeline = plan({
      regions,
      metadata: { ...plan().metadata, durationMs: 6800 },
      synchronization: { ...plan().synchronization, narration: [] },
    });
    const rhythm = analyzeRhythm(timeline);
    const directives = recommendPacing(timeline, rhythm);
    const third = directives.find((directive) => directive.sceneId === 'sc3')!;
    expect(third.adjustment).toBe('longer');
  });
});
