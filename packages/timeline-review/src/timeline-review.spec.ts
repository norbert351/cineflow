import { describe, expect, it } from 'vitest';
import type { TimelinePlan } from '@cineflow/shared';
import { detectTimelineIssues, validationReportFor } from './validate.js';
import { scoreTimeline } from './review.js';
import { reviseTimeline } from './revision.js';

function basePlan(): TimelinePlan {
  return {
    schemaVersion: '1.0.0',
    planId: 'timeline-1',
    scriptId: 'script-1',
    sourceRefs: { scenePlan: '1.0.0', visualPlan: '1.0.0' },
    metadata: {
      fps: 30,
      timecodeMode: 'non-drop-frame',
      vfrAware: false,
      timebase: 'milliseconds',
      resolution: { width: 1920, height: 1080 },
      aspectRatio: '16:9',
      durationMs: 30800,
    },
    tracks: [
      { id: 'video-1', kind: 'video', name: 'Video 1', index: 0, visible: true, locked: false, muted: false },
      { id: 'voiceover-1', kind: 'voiceover', name: 'Voiceover 1', index: 1, visible: true, locked: false, muted: false },
      { id: 'graphics-1', kind: 'graphics', name: 'Graphics 1', index: 2, visible: true, locked: false, muted: false },
    ],
    layers: [
      { id: 'video-base', name: 'video-base', kind: 'video', trackId: 'video-1', startMs: 0, endMs: 30800, priority: 0, visible: true, opacity: 1, blendMode: 'normal', dependencies: [] },
      { id: 'voiceover-layer', name: 'voiceover-layer', kind: 'voiceover', trackId: 'voiceover-1', startMs: 0, endMs: 30800, priority: 1, visible: true, opacity: 1, blendMode: 'normal', dependencies: [] },
    ],
    regions: [
      { id: 'region-sc1', kind: 'scene', startMs: 800, endMs: 10800, sceneId: 'sc1', assetRefs: ['pexels:a1'], label: '' },
      { id: 'region-sc2', kind: 'scene', startMs: 10800, endMs: 20800, sceneId: 'sc2', assetRefs: ['pexels:a2'], label: '' },
      { id: 'region-sc3', kind: 'scene', startMs: 20800, endMs: 29600, sceneId: 'sc3', assetRefs: ['pexels:a3'], label: '' },
      { id: 'region-post', kind: 'post-roll', startMs: 29600, endMs: 30800, assetRefs: [], label: '' },
    ],
    cuePoints: [],
    transitions: [],
    effects: [],
    captions: { enabled: true, style: 'bottom-center', maxCharsPerLine: 42, entries: [] },
    graphics: { entries: [] },
    synchronization: {
      narration: [
        { sentenceId: 's1', chapterId: 'c1', sceneId: 'sc1', text: 'A B C D E F.', startMs: 800, endMs: 4000, wpm: 150 },
        { sentenceId: 's2', chapterId: 'c1', sceneId: 'sc1', text: 'G H I J K L.', startMs: 4100, endMs: 7500, wpm: 150 },
        { sentenceId: 's3', chapterId: 'c2', sceneId: 'sc2', text: 'M N O P.', startMs: 10800, endMs: 14000, wpm: 150 },
      ],
      music: [
        { id: 'm1', kind: 'music', sceneId: 'sc1', startMs: 800, endMs: 10800, label: '' },
        { id: 'm2', kind: 'music', sceneId: 'sc2', startMs: 10800, endMs: 20800, label: '' },
        { id: 'm3', kind: 'music', sceneId: 'sc3', startMs: 20800, endMs: 29600, label: '' },
      ],
      sfx: [],
      silence: [],
      transitions: [],
    },
    validation: { passed: true, issues: [] },
    confidence: {
      overall: 0.9,
      scores: {
        synchronization: 0.9,
        continuity: 0.9,
        timelineEfficiency: 0.9,
        captionTiming: 0.9,
        graphicTiming: 0.9,
        visualRhythm: 0.9,
        audioRhythm: 0.9,
        scenePacing: 0.9,
        completeness: 0.9,
      },
      revision: 0,
    },
  };
}

describe('detectTimelineIssues', () => {
  it('returns no issues for a healthy plan', () => {
    expect(detectTimelineIssues(basePlan())).toEqual([]);
  });

  it('flags scenes without assets as missing-asset', () => {
    const plan = basePlan();
    plan.regions[0]!.assetRefs = [];
    const issues = detectTimelineIssues(plan);
    expect(issues.some((issue) => issue.type === 'missing-asset' && issue.sceneId === 'sc1')).toBe(true);
  });

  it('flags overlapping duplicate cues', () => {
    const plan = basePlan();
    plan.cuePoints = [
      { id: 'c1', kind: 'label', sceneId: 'sc1', atMs: 1000, durationMs: 2000, priority: 0, label: '' },
      { id: 'c2', kind: 'label', sceneId: 'sc1', atMs: 1500, durationMs: 2000, priority: 0, label: '' },
    ];
    const issues = detectTimelineIssues(plan);
    expect(issues.some((issue) => issue.type === 'overlap')).toBe(true);
  });

  it('flags overlapping captions as caption-conflict', () => {
    const plan = basePlan();
    plan.captions.entries = [
      { id: 'cap1', sentenceId: 's1', sceneId: 'sc1', groupId: 'g1', startMs: 1000, endMs: 3000, text: 'x', lines: ['x'], highlightWords: [], animationHint: 'fade', safeZone: 'bottom-center' },
      { id: 'cap2', sentenceId: 's2', sceneId: 'sc1', groupId: 'g2', startMs: 2500, endMs: 4000, text: 'y', lines: ['y'], highlightWords: [], animationHint: 'fade', safeZone: 'bottom-center' },
    ];
    const issues = detectTimelineIssues(plan);
    expect(issues.some((issue) => issue.type === 'caption-conflict')).toBe(true);
  });

  it('flags dead air between narration sentences', () => {
    const plan = basePlan();
    plan.synchronization.narration[1]!.startMs = 8000; // 3.5s gap after s1 ends at 4000
    const issues = detectTimelineIssues(plan);
    expect(issues.some((issue) => issue.type === 'dead-air')).toBe(true);
  });

  it('flags narration outside its scene region', () => {
    const plan = basePlan();
    plan.synchronization.narration[0]!.endMs = 20000; // scene sc1 ends at 10800
    const issues = detectTimelineIssues(plan);
    expect(issues.some((issue) => issue.type === 'timing-conflict' && issue.refId === 's1')).toBe(true);
  });

  it('flags layers referencing unknown tracks', () => {
    const plan = basePlan();
    plan.layers[1]!.trackId = 'no-such-track';
    const issues = detectTimelineIssues(plan);
    expect(issues.some((issue) => issue.type === 'track-conflict')).toBe(true);
  });

  it('flags equal-priority overlapping layers on the same track', () => {
    const plan = basePlan();
    plan.layers.push({ id: 'second-video', name: 'second-video', kind: 'video', trackId: 'video-1', startMs: 500, endMs: 30000, priority: 0, visible: true, opacity: 1, blendMode: 'normal', dependencies: [] });
    const issues = detectTimelineIssues(plan);
    expect(issues.some((issue) => issue.type === 'layer-conflict')).toBe(true);
  });

  it('flags uncovered gaps between scene regions', () => {
    const plan = basePlan();
    plan.regions[1]!.startMs = 15000; // sc2 starts 4.2s after sc1 ends
    const issues = detectTimelineIssues(plan);
    expect(issues.some((issue) => issue.type === 'transition-gap')).toBe(true);
  });

  it('flags duration mismatches against the metadata', () => {
    const plan = basePlan();
    plan.metadata.durationMs = 99999;
    const issues = detectTimelineIssues(plan);
    expect(issues.some((issue) => issue.type === 'duration-mismatch')).toBe(true);
  });
});

describe('scoreTimeline', () => {
  it('passes a healthy plan at the default threshold', () => {
    const review = scoreTimeline(basePlan());
    expect(review.passed).toBe(true);
    expect(review.scores.overall).toBeGreaterThanOrEqual(0.8);
    expect(review.affectedRegionIds).toEqual([]);
  });

  it('fails a plan with missing assets', () => {
    const plan = basePlan();
    plan.regions[0]!.assetRefs = [];
    const review = scoreTimeline(plan, { passThreshold: 0.8 });
    expect(review.scores.completeness).toBeLessThan(1);
    expect(review.affectedRegionIds).toContain('region-sc1');
  });

  it('computes all nine metrics in range', () => {
    const review = scoreTimeline(basePlan());
    const metrics = [
      review.scores.synchronization,
      review.scores.continuity,
      review.scores.timelineEfficiency,
      review.scores.captionTiming,
      review.scores.graphicTiming,
      review.scores.visualRhythm,
      review.scores.audioRhythm,
      review.scores.scenePacing,
      review.scores.completeness,
    ];
    for (const metric of metrics) {
      expect(metric).toBeGreaterThanOrEqual(0);
      expect(metric).toBeLessThanOrEqual(1);
    }
  });

  it('reports the revision count', () => {
    const review = scoreTimeline(basePlan(), { revision: 2 });
    expect(review.revision).toBe(2);
  });
});

describe('reviseTimeline', () => {
  it('touches only the affected region for a transition gap', () => {
    const plan = basePlan();
    plan.regions[1]!.startMs = 15000;
    const result = reviseTimeline(plan);
    const prev = result.plan.regions.find((region) => region.id === 'region-sc1')!;
    const next = result.plan.regions.find((region) => region.id === 'region-sc2')!;
    expect(prev.endMs).toBe(next.startMs); // gap closed by extending the previous scene
    expect(result.actions.some((action) => action.action === 'fill-gap')).toBe(true);
    // unrelated regions are untouched
    expect(result.plan.regions.find((region) => region.id === 'region-sc3')!.endMs).toBe(29600);
  });

  it('normalizes a duration mismatch', () => {
    const plan = basePlan();
    plan.metadata.durationMs = 99999;
    const result = reviseTimeline(plan);
    expect(result.plan.metadata.durationMs).toBe(30800);
    expect(result.actions.some((action) => action.action === 'normalize-duration')).toBe(true);
  });

  it('bumps priority to resolve a layer conflict', () => {
    const plan = basePlan();
    plan.layers.push({ id: 'second-video', name: 'second-video', kind: 'video', trackId: 'video-1', startMs: 500, endMs: 30000, priority: 0, visible: true, opacity: 1, blendMode: 'normal', dependencies: [] });
    const result = reviseTimeline(plan);
    expect(result.plan.validation.issues.filter((issue) => issue.type === 'layer-conflict')).toHaveLength(0);
    const priorities = new Set(result.plan.layers.filter((layer) => layer.trackId === 'video-1').map((layer) => layer.priority));
    expect(priorities.size).toBeGreaterThan(1);
    expect(result.actions.some((action) => action.action === 'reorder-layers')).toBe(true);
  });

  it('requests assets for a missing-asset scene without rebuilding', () => {
    const plan = basePlan();
    plan.regions[0]!.assetRefs = [];
    const result = reviseTimeline(plan);
    expect(result.actions.some((action) => action.action === 'request-assets' && action.sceneId === 'sc1')).toBe(true);
    expect(result.plan.regions).toHaveLength(plan.regions.length);
  });

  it('re-validates the revised plan', () => {
    const plan = basePlan();
    plan.metadata.durationMs = 99999;
    const result = reviseTimeline(plan);
    expect(result.plan.validation.issues.some((issue) => issue.type === 'duration-mismatch')).toBe(false);
  });

  it('returns a deep copy, never mutating the input', () => {
    const plan = basePlan();
    plan.metadata.durationMs = 99999;
    const before = JSON.stringify(plan);
    reviseTimeline(plan);
    expect(JSON.stringify(plan)).toBe(before);
  });

  it('produces a validation report helper consistent with detection', () => {
    const report = validationReportFor(basePlan());
    expect(report.passed).toBe(true);
  });
});
