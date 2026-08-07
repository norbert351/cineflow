import { describe, expect, it } from 'vitest';
import type { TimelinePlan } from '@cineflow/shared';
import { directMotion, MAX_EFFECTS_PER_SCENE } from './motion.js';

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
    synchronization: { narration: [], music: [], sfx: [], silence: [], transitions: [] },
    validation: { passed: true, issues: [] },
    confidence: { overall: 0.9, scores: { synchronization: 0.9, continuity: 0.9, timelineEfficiency: 0.9, captionTiming: 0.9, graphicTiming: 0.9, visualRhythm: 0.9, audioRhythm: 0.9, scenePacing: 0.9, completeness: 0.9 }, revision: 0 },
  };
  return { ...base, ...overrides };
}

describe('directMotion', () => {
  it('adds ken burns to image holds that have no motion', () => {
    const timeline = plan({
      regions: [
        { id: 'region-sc1', kind: 'scene', startMs: 800, endMs: 10800, sceneId: 'sc1', assetRefs: ['pexels:a1'], label: '' },
        { id: 'region-sc1-hold', kind: 'hold', startMs: 800, endMs: 10800, sceneId: 'sc1', assetRefs: ['pexels:a1'], label: 'static image hold' },
      ],
    });
    const map = directMotion(timeline);
    const entry = map.entries.find((motion) => motion.sceneId === 'sc1')!;
    expect(entry.kind).toBe('ken-burns');
    expect(entry.reason).toContain('image hold');
    expect(entry.intensity).toBeLessThanOrEqual(0.5);
  });

  it('leaves video footage alone when no effects are scheduled', () => {
    const map = directMotion(plan());
    expect(map.entries).toHaveLength(0);
  });

  it('grounds every scheduled effect with a reason', () => {
    const timeline = plan({
      effects: [
        { id: 'e1', kind: 'zoom', sceneId: 'sc1', startMs: 800, endMs: 10800, params: {}, keyframes: [], priority: 0.8 },
        { id: 'e2', kind: 'vignette', sceneId: 'sc2', startMs: 10800, endMs: 20800, params: {}, keyframes: [], priority: 0.5 },
        { id: 'e3', kind: 'speed-ramp', sceneId: 'sc3', startMs: 20800, endMs: 30800, params: {}, keyframes: [], priority: 0.6 },
      ],
    });
    const map = directMotion(timeline);
    expect(map.entries).toHaveLength(3);
    expect(map.entries.every((entry) => entry.reason.length >= 8)).toBe(true);
    expect(map.entries[0]!.kind).toBe('zoom');
    expect(map.entries[1]!.kind).toBe('vignette');
  });

  it('caps effects per scene', () => {
    const timeline = plan({
      effects: [
        { id: 'e1', kind: 'zoom', sceneId: 'sc1', startMs: 800, endMs: 10800, params: {}, keyframes: [], priority: 1 },
        { id: 'e2', kind: 'pan', sceneId: 'sc1', startMs: 800, endMs: 10800, params: {}, keyframes: [], priority: 0.9 },
        { id: 'e3', kind: 'blur', sceneId: 'sc1', startMs: 800, endMs: 10800, params: {}, keyframes: [], priority: 0.8 },
        { id: 'e4', kind: 'glow', sceneId: 'sc1', startMs: 800, endMs: 10800, params: {}, keyframes: [], priority: 0.2 },
      ],
    });
    const map = directMotion(timeline);
    const sc1 = map.entries.filter((entry) => entry.sceneId === 'sc1');
    expect(sc1.length).toBeLessThanOrEqual(MAX_EFFECTS_PER_SCENE);
  });

  it('breaks identical animation patterns across consecutive scenes', () => {
    const effects = ['sc1', 'sc2', 'sc3'].map((sceneId, i) => ({
      id: `e${i}`,
      kind: 'zoom' as const,
      sceneId,
      startMs: 800 + i * 10000,
      endMs: 800 + (i + 1) * 10000,
      params: {},
      keyframes: [],
      priority: 0.9,
    }));
    const map = directMotion(plan({ effects }));
    const kinds = map.entries.map((entry) => entry.kind);
    expect(kinds[0]).toBe('zoom');
    expect(kinds[1]).toBe('zoom');
    expect(kinds[2]).not.toBe('zoom');
    expect(map.entries[2]!.reason).toContain('pattern');
  });

  it('never exceeds the consecutive-same-kind budget', () => {
    const effects = ['sc1', 'sc2', 'sc3', 'sc4', 'sc5'].map((sceneId, i) => ({
      id: `e${i}`,
      kind: 'zoom' as const,
      sceneId,
      startMs: 800 + i * 10000,
      endMs: 800 + (i + 1) * 10000,
      params: {},
      keyframes: [],
      priority: 0.9,
    }));
    const regions = effects.map((effect) => ({
      id: `region-${effect.sceneId}`,
      kind: 'scene' as const,
      startMs: effect.startMs,
      endMs: effect.endMs,
      sceneId: effect.sceneId,
      assetRefs: [],
      label: '',
    }));
    const map = directMotion(plan({ effects, regions, metadata: { ...plan().metadata, durationMs: 50800 } }));
    const kinds = map.entries.map((entry) => entry.kind);
    let run = 1;
    let maxRun = 1;
    for (let i = 1; i < kinds.length; i += 1) {
      run = kinds[i] === kinds[i - 1] ? run + 1 : 1;
      maxRun = Math.max(maxRun, run);
    }
    expect(maxRun).toBeLessThanOrEqual(2);
  });
});
