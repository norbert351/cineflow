import { describe, expect, it } from 'vitest';
import {
  timelinePlanSchema,
  timelineReviewSchema,
  timelineBuilderInputSchema,
  layerDefinitionSchema,
  timelineRegionSchema,
  effectScheduleEntrySchema,
  captionEntrySchema,
  narrationSyncEntrySchema,
  validationReportSchema,
  timelineConfidenceSchema,
  TRACK_KINDS,
  CUE_KINDS,
  EFFECT_KINDS,
  TIMELINE_ISSUE_TYPES,
  TIMELINE_REVIEW_METRICS,
} from './timeline-platform.js';
import { timelinePlanningOutputSchema } from './timeline-planning.js';

const CHANNEL = {
  schemaVersion: '1.0.0',
  name: 'deep-ocean',
  niche: 'ocean mysteries',
  brand: {
    name: 'Deep Ocean',
    colors: ['#0a3d62'],
    fonts: { heading: 'Merriweather', body: 'Inter' },
    watermark: { enabled: true },
  },
  voice: { provider: 'elevenlabs', voice: 'narrator' },
  tone: { style: 'documentary', pacing: 'measured', language: 'en' },
  pacing: { retentionEventEverySec: 15, maxStaticVisualSec: 8 },
  visual: { kenBurns: { enabled: true, intensity: 0.002 }, diversity: { minUniqueAssets: 20, maxUsesPerAsset: 3 } },
  music: { provider: 'pixabay-music', defaultMood: 'mysterious' },
  captions: { enabled: true, style: 'bottom-center', maxCharsPerLine: 42 },
  thumbnail: { palette: 'channel', textStyle: 'bold headline' },
  qualityGate: { passThreshold: 8, maxRevisions: 3 },
  platform: { targets: ['youtube'] },
} as const;

function planFixture() {
  return {
    schemaVersion: '1.0.0',
    planId: 'timeline-prod-1',
    scriptId: 'script-1',
    sourceRefs: { scenePlan: '1.0.0', visualPlan: '1.0.0' },
    metadata: {
      fps: 30,
      timecodeMode: 'non-drop-frame',
      vfrAware: false,
      timebase: 'milliseconds',
      resolution: { width: 1920, height: 1080 },
      aspectRatio: '16:9',
      durationMs: 10000,
    },
    tracks: [
      { id: 'video-1', kind: 'video', name: 'Video 1', index: 0 },
      { id: 'voiceover-1', kind: 'voiceover', name: 'Voiceover 1', index: 2 },
    ],
    layers: [
      {
        id: 'video-base',
        name: 'Video Base',
        kind: 'video',
        trackId: 'video-1',
        startMs: 0,
        endMs: 10000,
        priority: 0,
      },
    ],
    regions: [
      { id: 'region-sc1', kind: 'scene', startMs: 0, endMs: 5000, sceneId: 'sc1', assetRefs: ['a1'] },
      { id: 'region-sc2', kind: 'scene', startMs: 5000, endMs: 10000, sceneId: 'sc2', assetRefs: ['a2'] },
    ],
    cuePoints: [{ id: 'cue-1', kind: 'lower-third', sceneId: 'sc1', atMs: 500, durationMs: 3000 }],
    transitions: [
      { id: 'tr-1', fromSceneId: 'sc1', toSceneId: 'sc2', type: 'hard-cut', durationMs: 0, boundaryMs: 5000, overlapMs: 0 },
    ],
    effects: [{ id: 'fx-1', kind: 'ken-burns', sceneId: 'sc1', startMs: 0, endMs: 5000, params: { zoom: 1.08 } }],
    captions: {
      enabled: true,
      style: 'bottom-center',
      maxCharsPerLine: 42,
      entries: [
        {
          id: 'cap-1',
          sentenceId: 's1',
          sceneId: 'sc1',
          groupId: 'sc1:g0',
          startMs: 0,
          endMs: 2500,
          text: 'The deep ocean hides secrets.',
          lines: ['The deep ocean hides secrets.'],
        },
      ],
    },
    graphics: {
      entries: [
        {
          id: 'gfx-1',
          kind: 'lower-third',
          sceneId: 'sc1',
          startMs: 500,
          endMs: 3500,
          config: { text: 'The Mariana Trench', font: 'Inter', color: '#ffffff', position: 'bottom-left', animation: 'fade' },
        },
      ],
    },
    synchronization: {
      narration: [
        {
          sentenceId: 's1',
          chapterId: 'chapter-1',
          sceneId: 'sc1',
          text: 'The deep ocean hides secrets.',
          startMs: 0,
          endMs: 2500,
          wpm: 150,
        },
      ],
      music: [{ id: 'sync-m1', kind: 'music', sceneId: 'sc1', startMs: 0, endMs: 10000, ref: 'music-1', label: '' }],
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

describe('timeline platform contracts', () => {
  it('validates a complete TimelinePlan', () => {
    const result = timelinePlanSchema.safeParse(planFixture());
    expect(result.success).toBe(true);
  });

  it('rejects a plan with overlapping region times via the refine', () => {
    const bad = planFixture();
    bad.regions[1] = { ...bad.regions[1]!, startMs: 5000, endMs: 5000 };
    const result = timelinePlanSchema.safeParse(bad);
    expect(result.success).toBe(false);
  });

  it('rejects unknown keys on the plan (strict)', () => {
    const bad = { ...planFixture(), extra: true } as unknown;
    expect(timelinePlanSchema.safeParse(bad).success).toBe(false);
  });

  it('rejects unknown keys on nested layer definitions (strict)', () => {
    const bad = planFixture();
    bad.layers[0] = { ...bad.layers[0]!, blend: 'weird' } as never;
    expect(layerDefinitionSchema.safeParse(bad.layers[0]).success).toBe(false);
  });

  it('rejects an effect whose end is not after its start', () => {
    const bad = {
      id: 'fx-x',
      kind: 'zoom',
      sceneId: 'sc1',
      startMs: 3000,
      endMs: 2000,
    };
    expect(effectScheduleEntrySchema.safeParse(bad).success).toBe(false);
  });

  it('rejects a caption entry whose end is not after its start', () => {
    const bad = {
      id: 'cap-x',
      sentenceId: 's1',
      sceneId: 'sc1',
      groupId: 'g',
      startMs: 4000,
      endMs: 4000,
      text: 'x',
      lines: ['x'],
    };
    expect(captionEntrySchema.safeParse(bad).success).toBe(false);
  });

  it('rejects a narration sync entry with inverted range', () => {
    const bad = {
      sentenceId: 's1',
      chapterId: 'c1',
      sceneId: 'sc1',
      text: 'x',
      startMs: 5000,
      endMs: 1000,
      wpm: 150,
    };
    expect(narrationSyncEntrySchema.safeParse(bad).success).toBe(false);
  });

  it('rejects a region with inverted range', () => {
    const bad = { id: 'r1', kind: 'scene', startMs: 9000, endMs: 1000 };
    expect(timelineRegionSchema.safeParse(bad).success).toBe(false);
  });

  it('validates a review payload', () => {
    const review = {
      schemaVersion: '1.0.0',
      planId: 'timeline-prod-1',
      scores: {
        synchronization: 0.8,
        continuity: 0.8,
        timelineEfficiency: 0.8,
        captionTiming: 0.8,
        graphicTiming: 0.8,
        visualRhythm: 0.8,
        audioRhythm: 0.8,
        scenePacing: 0.8,
        completeness: 0.8,
        overall: 0.8,
      },
      issues: [],
      affectedRegionIds: [],
      passed: true,
      revision: 0,
    };
    expect(timelineReviewSchema.safeParse(review).success).toBe(true);
  });

  it('validates a confidence payload and clamps score ranges', () => {
    const good = timelineConfidenceSchema.safeParse({
      overall: 0.7,
      scores: {
        synchronization: 0.7,
        continuity: 0.7,
        timelineEfficiency: 0.7,
        captionTiming: 0.7,
        graphicTiming: 0.7,
        visualRhythm: 0.7,
        audioRhythm: 0.7,
        scenePacing: 0.7,
        completeness: 0.7,
      },
      revision: 1,
    });
    expect(good.success).toBe(true);
    const bad = timelineConfidenceSchema.safeParse({
      overall: 1.5,
      scores: {
        synchronization: 0.7,
        continuity: 0.7,
        timelineEfficiency: 0.7,
        captionTiming: 0.7,
        graphicTiming: 0.7,
        visualRhythm: 0.7,
        audioRhythm: 0.7,
        scenePacing: 0.7,
        completeness: 0.7,
      },
      revision: 1,
    });
    expect(bad.success).toBe(false);
  });

  it('validates the builder input and accepts optional frame accuracy overrides', () => {
    const input = {
      channel: CHANNEL,
      script: {},
      scenePlan: {},
      visualPlan: {},
      fps: 23.976,
      resolution: { width: 1080, height: 1920 },
      aspectRatio: '9:16',
      timecodeMode: 'drop-frame',
      vfrAware: true,
    };
    expect(timelineBuilderInputSchema.safeParse(input).success).toBe(true);
    expect(timelineBuilderInputSchema.safeParse({ channel: CHANNEL }).success).toBe(false);
  });

  it('the timeline planning output contract is the rich TimelinePlan', () => {
    expect(timelinePlanningOutputSchema).toBe(timelinePlanSchema);
    const result = timelinePlanningOutputSchema.safeParse(planFixture());
    expect(result.success).toBe(true);
  });

  it('covers every track kind, cue kind, effect kind, issue type, and review metric', () => {
    expect(TRACK_KINDS).toContain('video');
    expect(TRACK_KINDS).toContain('camera-motion');
    expect(TRACK_KINDS).toContain('metadata');
    expect(CUE_KINDS).toContain('timeline-marker');
    expect(CUE_KINDS).toContain('progress-indicator');
    expect(EFFECT_KINDS).toContain('ken-burns');
    expect(EFFECT_KINDS).toContain('speed-ramp');
    expect(EFFECT_KINDS).toContain('motion-blur');
    expect(TIMELINE_ISSUE_TYPES).toContain('dead-air');
    expect(TIMELINE_ISSUE_TYPES).toContain('transition-gap');
    expect(TIMELINE_REVIEW_METRICS).toHaveLength(9);
    expect(TIMELINE_REVIEW_METRICS).toContain('timelineEfficiency');
  });

  it('validation report accepts empty issue lists', () => {
    expect(validationReportSchema.safeParse({ passed: true, issues: [] }).success).toBe(true);
    expect(validationReportSchema.safeParse({ passed: false }).success).toBe(true);
  });
});
