import { describe, expect, it } from 'vitest';
import type { ChannelConfig, ScenePlan, SceneShot, SynchronizationMap } from '@cineflow/shared';
import { buildCaptionPlan, wrapText, highlightFor, animationFor } from './captions.js';

const CHANNEL: ChannelConfig = {
  schemaVersion: '1.0.0',
  name: 'deep-ocean',
  niche: 'ocean mysteries',
  brand: {
    name: 'Deep Ocean',
    colors: ['#0a3d62'],
    fonts: { heading: 'Merriweather', body: 'Inter' },
    watermark: { enabled: true, position: 'bottom-right' },
  },
  voice: { provider: 'elevenlabs', voice: 'narrator', speed: 1, pitch: 0 },
  tone: { style: 'documentary', pacing: 'measured', language: 'en' },
  pacing: { retentionEventEverySec: 15, maxStaticVisualSec: 8 },
  visual: { kenBurns: { enabled: true, intensity: 0.002 }, diversity: { minUniqueAssets: 20, maxUsesPerAsset: 3 } },
  music: { provider: 'pixabay-music', defaultMood: 'mysterious', duckingDb: 6 },
  captions: { enabled: true, style: 'bottom-center', maxCharsPerLine: 20 },
  thumbnail: { palette: 'channel', textStyle: 'bold headline' },
  qualityGate: { passThreshold: 8, maxRevisions: 3 },
  platform: { targets: ['youtube'] },
};

function scenePlan(scenes: SceneShot[]): ScenePlan {
  return {
    schemaVersion: '1.0.0',
    scriptId: 'script-1',
    scenes,
    storyboard: [{ sceneId: scenes[0]!.id, purpose: 'establish', visualDescription: 'x', cameraDirection: 'y', motionIntent: 'z', transition: 'hard-cut', timing: '10s', expectedAssets: [], graphicPlaceholders: [], audioNotes: 'a' }],
    continuity: { violations: [], passed: true },
    timing: scenes.map((scene) => ({ sceneId: scene.id, durationSec: 10, attentionCurve: 'hold' as const })),
    totalDurationSec: scenes.length * 10,
    sceneConfidence: 0.9,
  };
}

function sceneShot(id: string, energy = 0.5): SceneShot {
  return {
    id,
    narrationRef: 'chapter-1',
    startTimeSec: 0,
    endTimeSec: 10,
    estimatedDurationSec: 10,
    narrativePurpose: 'establish',
    viewerObjective: 'understand',
    emotion: 'curiosity',
    energy,
    revealStage: 'setup',
    visualGoal: `visual goal ${id}`,
    primarySubject: `subject ${id}`,
    secondarySubject: '',
    action: 'reveal',
    location: 'ocean',
    historicalPeriod: '',
    timeOfDay: 'noon',
    requiredVisualType: 'stock-video',
    visualComplexity: 0.5,
    expectedMotion: 'slow push in',
    cameraLanguage: 'push-in',
    transitionStyle: 'hard-cut',
    soundPriority: 'low',
    musicIntensity: 0.5,
    silenceOpportunity: false,
    graphicOpportunity: false,
    expectedVisualDensity: 0.5,
    sceneConfidence: 0.9,
  };
}

function sync(narration: SynchronizationMap['narration']): SynchronizationMap {
  return { narration, music: [], sfx: [], silence: [], transitions: [] };
}

describe('buildCaptionPlan', () => {
  it('creates one caption entry per narration sentence with exact timing', () => {
    const plan = scenePlan([sceneShot('sc1')]);
    const map = sync([
      { sentenceId: 's1', chapterId: 'c1', sceneId: 'sc1', text: 'First sentence here.', startMs: 800, endMs: 3000, wpm: 150 },
      { sentenceId: 's2', chapterId: 'c1', sceneId: 'sc1', text: 'Second sentence here.', startMs: 3100, endMs: 5500, wpm: 150 },
    ]);
    const captions = buildCaptionPlan({ channel: CHANNEL, sync: map, scenePlan: plan });
    expect(captions.enabled).toBe(true);
    expect(captions.entries).toHaveLength(2);
    expect(captions.entries[0]!.startMs).toBe(800);
    expect(captions.entries[0]!.endMs).toBe(3000);
    expect(captions.entries[1]!.safeZone).toBe('bottom-center');
  });

  it('returns an empty plan when captions are disabled', () => {
    const disabled = { ...CHANNEL, captions: { ...CHANNEL.captions, enabled: false } };
    const captions = buildCaptionPlan({ channel: disabled, sync: sync([]), scenePlan: scenePlan([sceneShot('sc1')]) });
    expect(captions.enabled).toBe(false);
    expect(captions.entries).toEqual([]);
  });

  it('wraps long sentences into lines within the character budget', () => {
    const long = 'This is a very long narration sentence that should be wrapped into multiple lines.';
    const plan = scenePlan([sceneShot('sc1')]);
    const map = sync([
      { sentenceId: 's1', chapterId: 'c1', sceneId: 'sc1', text: long, startMs: 800, endMs: 8000, wpm: 150 },
    ]);
    const captions = buildCaptionPlan({ channel: CHANNEL, sync: map, scenePlan: plan });
    const entry = captions.entries[0]!;
    expect(entry.lines.length).toBeGreaterThan(1);
    for (const line of entry.lines) {
      expect(line.length).toBeLessThanOrEqual(20);
    }
  });

  it('groups contiguous short sentences into the same group', () => {
    const plan = scenePlan([sceneShot('sc1')]);
    const map = sync([
      { sentenceId: 's1', chapterId: 'c1', sceneId: 'sc1', text: 'Short one.', startMs: 800, endMs: 2500, wpm: 150 },
      { sentenceId: 's2', chapterId: 'c1', sceneId: 'sc1', text: 'Short two.', startMs: 2550, endMs: 4200, wpm: 150 },
    ]);
    const captions = buildCaptionPlan({ channel: CHANNEL, sync: map, scenePlan: plan });
    expect(captions.entries[0]!.groupId).toBe(captions.entries[1]!.groupId);
  });

  it('splits groups when sentences are far apart', () => {
    const plan = scenePlan([sceneShot('sc1')]);
    const map = sync([
      { sentenceId: 's1', chapterId: 'c1', sceneId: 'sc1', text: 'Short one.', startMs: 800, endMs: 2500, wpm: 150 },
      { sentenceId: 's2', chapterId: 'c1', sceneId: 'sc1', text: 'Short two.', startMs: 6000, endMs: 8000, wpm: 150 },
    ]);
    const captions = buildCaptionPlan({ channel: CHANNEL, sync: map, scenePlan: plan });
    expect(captions.entries[0]!.groupId).not.toBe(captions.entries[1]!.groupId);
  });

  it('selects highlight words of six or more characters', () => {
    const words = highlightFor('The mysterious ocean floor holds incredible secrets beneath');
    expect(words.length).toBeGreaterThan(0);
    expect(words.length).toBeLessThanOrEqual(3);
    for (const word of words) {
      expect(word.length).toBeGreaterThanOrEqual(6);
    }
  });

  it('picks animation hints from scene energy', () => {
    expect(animationFor(0.9)).toBe('pop');
    expect(animationFor(0.6)).toBe('slide');
    expect(animationFor(0.2)).toBe('fade');
  });

  it('wrapText never exceeds the budget and keeps every word', () => {
    const lines = wrapText('alpha beta gamma delta epsilon zeta eta theta', 10);
    for (const line of lines) expect(line.length).toBeLessThanOrEqual(10);
    expect(lines.join(' ').split(/\s+/).length).toBe(8);
  });

  it('uses the configured safe zone', () => {
    const custom = { ...CHANNEL, captions: { ...CHANNEL.captions, style: 'top-center' } };
    const plan = scenePlan([sceneShot('sc1')]);
    const map = sync([{ sentenceId: 's1', chapterId: 'c1', sceneId: 'sc1', text: 'Hello there.', startMs: 800, endMs: 2000, wpm: 150 }]);
    const captions = buildCaptionPlan({ channel: custom, sync: map, scenePlan: plan });
    expect(captions.entries[0]!.safeZone).toBe('top-center');
  });
});
