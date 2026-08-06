import { describe, expect, it } from 'vitest';
import type { CreativeBlueprint, ScriptReport } from '@cineflow/shared';
import { direct } from '@cineflow/director';
import { generateScenes, narrationBeats } from './generator.js';

export { generateScenes } from './generator.js';

export const SCRIPT: ScriptReport = {
  schemaVersion: '1.0.0',
  topic: 'Roman engineering',
  title: 'How Rome Built Forever',
  alternativeTitles: [],
  selectedHook: {
    id: 'hook-1',
    type: 'question',
    text: 'Why did the aqueducts outlast the empire?',
    curiosity: 0.9,
    novelty: 0.7,
    retention: 0.8,
    audienceFit: 0.9,
    overall: 0.83,
    sourceIds: [],
  },
  hook: 'Why did the aqueducts outlast the empire?',
  estimatedDurationSec: 600,
  wordCount: 1200,
  readingTimeSec: 300,
  narration: [
    { chapterId: 'chapter-1', title: 'Opening', paragraphs: [{ text: 'Rome built the aqueducts in 27 BC.', sourceIds: [], visualCues: [] }] },
    { chapterId: 'chapter-2', title: 'Origins', paragraphs: [{ text: 'Concrete that sets underwater changed everything.', sourceIds: [], visualCues: [] }] },
    { chapterId: 'chapter-3', title: 'Reveal', paragraphs: [{ text: 'The secret was volcanic ash mixed with lime.', sourceIds: [], visualCues: [] }] },
    { chapterId: 'chapter-4', title: 'Closing', paragraphs: [{ text: 'That is why the bridges still stand today.', sourceIds: [], visualCues: [] }] },
  ],
  chapterBreakdown: [],
  storyBeats: [],
  visualCues: [],
  citationReferences: [],
  transitionNotes: [],
  musicSuggestions: ['orchestral'],
  emotionalCurve: [
    { label: 'curiosity', intensity: 0.9 },
    { label: 'wonder', intensity: 0.7 },
    { label: 'awe', intensity: 0.9 },
    { label: 'satisfaction', intensity: 0.5 },
  ],
  seoKeywords: [],
  thumbnailIdeas: [],
  confidence: 0.8,
};

export function makeBlueprint(): CreativeBlueprint {
  return direct(SCRIPT).blueprint;
}

describe('narrationBeats', () => {
  it('creates one beat per paragraph in chapter order', () => {
    const beats = narrationBeats(SCRIPT);
    expect(beats).toHaveLength(4);
    expect(beats[0]!.narrationRef).toBe('chapter-1:para-0');
    expect(beats[3]!.narrationRef).toBe('chapter-4:para-0');
  });

  it('opens on setup and closes on resolution', () => {
    const beats = narrationBeats(SCRIPT);
    expect(beats[0]!.revealStage).toBe('setup');
    expect(beats[3]!.revealStage).toBe('resolution');
  });
});

describe('generateScenes', () => {
  it('produces a scene per beat with contiguous timing', () => {
    const scenes = generateScenes({ script: SCRIPT, blueprint: makeBlueprint() });
    expect(scenes).toHaveLength(4);
    expect(scenes[0]!.startTimeSec).toBe(0);
    expect(scenes[0]!.endTimeSec).toBe(scenes[0]!.estimatedDurationSec);
    for (let i = 1; i < scenes.length; i += 1) {
      expect(scenes[i]!.startTimeSec).toBe(scenes[i - 1]!.endTimeSec);
    }
  });

  it('assigns cinematic intent to every scene', () => {
    const scenes = generateScenes({ script: SCRIPT, blueprint: makeBlueprint() });
    for (const scene of scenes) {
      expect(scene.cameraLanguage).toBeTruthy();
      expect(scene.transitionStyle).toBeTruthy();
      expect(scene.requiredVisualType).toBeTruthy();
      expect(scene.composition).toBeDefined();
      expect(scene.expectedMotion).toBeTruthy();
    }
  });

  it('keeps confidence within the schema bounds', () => {
    const scenes = generateScenes({ script: SCRIPT, blueprint: makeBlueprint() });
    for (const scene of scenes) {
      expect(scene.sceneConfidence).toBeLessThanOrEqual(1);
      expect(scene.sceneConfidence).toBeGreaterThanOrEqual(0);
    }
  });

  it('varies camera language across scenes', () => {
    const scenes = generateScenes({ script: SCRIPT, blueprint: makeBlueprint() });
    const languages = new Set(scenes.map((s) => s.cameraLanguage));
    expect(languages.size).toBeGreaterThan(1);
  });

  it('uses the previous scene emotion for the transition decision', () => {
    const scenes = generateScenes({ script: SCRIPT, blueprint: makeBlueprint() });
    // first scene has no previous, so it is a hard cut
    expect(scenes[0]!.transitionStyle).toBe('hard-cut');
  });
});
