import { describe, expect, it } from 'vitest';
import type { SceneShot } from '@cineflow/shared';
import { buildStoryboard } from './generator.js';

function scene(id: string, overrides: Partial<SceneShot> = {}): SceneShot {
  return {
    id,
    narrationRef: 'chapter-1:para-0',
    startTimeSec: 0,
    endTimeSec: 10,
    estimatedDurationSec: 10,
    narrativePurpose: 'establish the subject and the stakes',
    viewerObjective: 'form a mental picture of the subject',
    emotion: 'curiosity',
    energy: 0.6,
    revealStage: 'setup',
    visualGoal: 'show the aqueduct in context',
    primarySubject: 'aqueduct',
    secondarySubject: '',
    action: 'slow pan over the subject',
    location: 'the topic landscape',
    historicalPeriod: '',
    timeOfDay: 'morning',
    requiredVisualType: 'stock-video',
    visualComplexity: 0.5,
    expectedMotion: 'smooth pan',
    cameraLanguage: 'wide-shot',
    transitionStyle: 'hard-cut',
    soundPriority: 'medium',
    musicIntensity: 0.5,
    silenceOpportunity: false,
    graphicOpportunity: false,
    expectedVisualDensity: 0.5,
    sceneConfidence: 0.8,
    ...overrides,
  };
}

describe('buildStoryboard', () => {
  it('builds one entry per scene in order', () => {
    const entries = buildStoryboard([scene('s1'), scene('s2')]);
    expect(entries).toHaveLength(2);
    expect(entries[0]!.sceneId).toBe('s1');
    expect(entries[1]!.sceneId).toBe('s2');
  });

  it('derives every field from the scene', () => {
    const entry = buildStoryboard([scene('s1')])[0]!;
    expect(entry).toBeDefined();
    expect(entry).toBeDefined();
    expect(entry).toBeDefined();
    expect(entry.purpose).toContain('establish');
    expect(entry.visualDescription).toContain('aqueduct');
    expect(entry.cameraDirection).toContain('wide shot');
    expect(entry.motionIntent).toContain('pan');
    expect(entry.transition).toBe('hard-cut');
    expect(entry.timing).toContain('10s');
    expect(entry.audioNotes.length).toBeGreaterThan(10);
  });

  it('lists expected assets for the visual type and subject', () => {
    const entry = buildStoryboard([scene('s1')])[0]!;
    expect(entry).toBeDefined();
    expect(entry).toBeDefined();
    expect(entry.expectedAssets.length).toBeGreaterThan(0);
    expect(entry.expectedAssets[0]).toContain('stock video');
    expect(entry.expectedAssets[0]).toContain('aqueduct');
  });

  it('adds graphic placeholders when the scene has a graphic opportunity', () => {
    const entry = buildStoryboard([scene('s1', { graphicOpportunity: true, revealStage: 'setup' })])[0]!;
    expect(entry).toBeDefined();
    expect(entry.graphicPlaceholders).toContain('location label');
  });

  it('leaves placeholders empty without a graphic opportunity', () => {
    const entry = buildStoryboard([scene('s1', { graphicOpportunity: false })])[0]!;
    expect(entry).toBeDefined();
    expect(entry.graphicPlaceholders).toEqual([]);
  });

  it('notes silence beats in the audio notes', () => {
    const entry = buildStoryboard([scene('s1', { silenceOpportunity: true, energy: 0.9 })])[0]!;
    expect(entry).toBeDefined();
    expect(entry.audioNotes).toContain('silence');
  });
});
