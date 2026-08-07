import { describe, expect, it } from 'vitest';
import type { TimelinePlan } from '@cineflow/shared';
import { createDecision, decisionIdFor, sceneRegions, sceneBoundaries, narrationByScene, narrationMsPerScene, clamp01 } from './decisions.js';

describe('createDecision', () => {
  it('builds a decision with defaults', () => {
    const decision = createDecision({
      type: 'cut',
      regionId: 'region-sc1',
      sceneId: 'sc1',
      reason: 'keep the cut on the narration beat',
      source: 'rhythm:rapid-cuts',
      expectedEffect: 'clean boundary',
    });
    expect(decision.decisionId).toMatch(/^dec-cut-region-sc1-/);
    expect(decision.priority).toBe(0.5);
    expect(decision.confidence).toBe(0.8);
    expect(decision.dependencies).toEqual([]);
    expect(decision.params).toEqual({});
    expect(decision.sceneId).toBe('sc1');
  });

  it('generates stable ids from type, region, and source', () => {
    const a = decisionIdFor('hold', 'region-sc1', 'rhythm:long-static-sequence');
    const b = decisionIdFor('hold', 'region-sc1', 'rhythm:long-static-sequence');
    expect(a).toBe(b);
    expect(a).not.toBe(decisionIdFor('hold', 'region-sc1', 'attention:risk'));
  });

  it('clamps values into range', () => {
    expect(clamp01(1.5)).toBe(1);
    expect(clamp01(-1)).toBe(0);
    expect(clamp01(0.5)).toBe(0.5);
  });
});

function plan(): TimelinePlan {
  return {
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
}

describe('region helpers', () => {
  it('lists scene regions in playback order', () => {
    const scenes = sceneRegions(plan());
    expect(scenes.map((scene) => scene.sceneId)).toEqual(['sc1', 'sc2', 'sc3']);
    expect(scenes[0]!.durationMs).toBe(10000);
    expect(scenes[0]!.assetRefs).toEqual(['pexels:a1']);
  });

  it('finds consecutive boundaries', () => {
    const boundaries = sceneBoundaries(plan());
    expect(boundaries).toHaveLength(2);
    expect(boundaries[0]!.fromSceneId).toBe('sc1');
    expect(boundaries[0]!.toSceneId).toBe('sc2');
    expect(boundaries[0]!.boundaryMs).toBe(10800);
  });

  it('groups narration by scene and totals durations', () => {
    const byScene = narrationByScene(plan());
    expect(byScene.get('sc1')).toHaveLength(2);
    expect(byScene.get('sc2')).toHaveLength(1);
    expect(narrationMsPerScene(plan()).get('sc1')).toBe(6100);
  });
});
