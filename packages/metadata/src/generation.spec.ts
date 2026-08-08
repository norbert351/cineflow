import { describe, expect, it } from 'vitest';
import type { ResearchOutput, ScriptReport, TimelinePlan } from '@cineflow/shared';
import { chaptersFromTimeline, formatTimestamp, generateDescription, generateTitleCandidates, isClickbait, rankTitleCandidates } from './generation.js';

const research: ResearchOutput = {
  schemaVersion: '1.0.0', summary: 'Bioluminescence evolved independently many times in marine lineages.',
  narrativeArc: ['light in darkness'], controversies: [], topicOptions: [
    { title: 'The Arms Race in the Dark Ocean', hook: 'Light is a weapon down here', curiosity: 9, uniqueness: 8, visualPotential: 9, rationale: 'strong visuals' },
    { title: 'How Squid Make Their Own Light', hook: 'Cells that glow on command', curiosity: 8, uniqueness: 7, visualPotential: 8, rationale: 'clear topic' },
    { title: 'SHOCKING Truth the Ocean Hides', hook: "you won't believe this", curiosity: 10, uniqueness: 9, visualPotential: 8, rationale: 'clickbait' },
  ],
  keyFacts: [{ claim: 'Bioluminescence evolved independently in marine organisms', confidence: 'high', sourceRefs: [{ source: 'Scripps study', url: 'https://example.org/study', accessedAt: '2026-08-03T00:00:00Z', type: 'peer-reviewed' }] }, { claim: 'Deep sea animals use light as a weapon in an arms race', confidence: 'high', sourceRefs: [{ source: 'Deep Sea Biology', url: 'https://example.org/arms-race', accessedAt: '2026-08-03T00:00:00Z', type: 'peer-reviewed' }] }],
};

const script: ScriptReport = {
  schemaVersion: '1.0.0', topic: 'bioluminescence', title: 'Light in the Dark Ocean', alternativeTitles: ['Deep Sea Light Show'],
  selectedHook: { id: 'h1', type: 'question', text: 'What glows in the deep?', curiosity: 8, novelty: 7, retention: 7, audienceFit: 8, overall: 8, sourceIds: [] },
  hook: 'What glows in the deep?', estimatedDurationSec: 120, wordCount: 300, readingTimeSec: 120,
  narration: [{ chapterId: 'c1', title: 'Intro', paragraphs: [{ text: 'Deep water hides strange lights.', sourceIds: [], visualCues: [] }] }],
  chapterBreakdown: [{ id: 'c1', title: 'Intro', goal: 'hook', keyFacts: [], visualOpportunities: [], narrationGoal: 'hook', emotionalObjective: 'curiosity', expectedDurationSec: 20, transition: 'cut' }],
  storyBeats: [{ id: 'b1', type: 'hook', label: 'hook', intent: 'grab attention', sourceIds: [] }],
  visualCues: [], citationReferences: ['Scripps study'], transitionNotes: [], musicSuggestions: [], emotionalCurve: [{ label: 'curiosity', intensity: 7 }],
  seoKeywords: ['bioluminescence'], thumbnailIdeas: ['glowing squid'], confidence: 0.9,
};

const timeline: TimelinePlan = {
  schemaVersion: '1.0.0', planId: 'tl', scriptId: 's1', sourceRefs: { scenePlan: '1', visualPlan: '1' },
  metadata: { fps: 24, timecodeMode: 'non-drop-frame', vfrAware: false, timebase: 'milliseconds', resolution: { width: 1920, height: 1080 }, aspectRatio: '16:9', durationMs: 120000 },
  tracks: [{ id: 'v1', kind: 'video', name: 'V', index: 0, visible: true, locked: false, muted: false }],
  layers: [{ id: 'l1', name: 'L', kind: 'video', trackId: 'v1', startMs: 0, endMs: 120000, priority: 0, visible: true, opacity: 1, blendMode: 'normal', dependencies: [] }],
  regions: [], cuePoints: [], transitions: [], effects: [], captions: { enabled: false, style: 'bottom-center', maxCharsPerLine: 42, entries: [] }, graphics: { entries: [] },
  synchronization: {
    narration: [
      { sentenceId: 's1', chapterId: 'c1', sceneId: 'sc1', text: 'Deep water hides strange lights in the dark ocean.', startMs: 0, endMs: 30000, wpm: 120 },
      { sentenceId: 's2', chapterId: 'c2', sceneId: 'sc2', text: 'The arms race plays out in total darkness.', startMs: 45000, endMs: 90000, wpm: 120 },
    ],
    music: [], sfx: [], silence: [], transitions: [],
  },
  validation: { passed: true, issues: [] },
  confidence: { overall: 0.9, scores: { synchronization: 9, continuity: 9, timelineEfficiency: 9, captionTiming: 9, graphicTiming: 9, visualRhythm: 9, audioRhythm: 9, scenePacing: 9, completeness: 9 }, revision: 0 },
};

describe('title generation', () => {
  it('generates multiple grounded candidates with scores', () => {
    const candidates = generateTitleCandidates({ script, research });
    expect(candidates.length).toBeGreaterThanOrEqual(3);
    for (const candidate of candidates) {
      expect(candidate.title.length).toBeLessThanOrEqual(100);
      expect(candidate.factualConfidence).toBeGreaterThan(0);
      expect(candidate.curiosityStrength).toBeGreaterThanOrEqual(1);
      expect(isClickbait(candidate.title)).toBe(false);
    }
  });

  it('never emits clickbait topics', () => {
    const candidates = generateTitleCandidates({ script, research });
    expect(candidates.some((c) => c.title.includes('SHOCKING'))).toBe(false);
    expect(isClickbait("You won't believe this secret")).toBe(true);
    expect(isClickbait('Hurry, act fast now')).toBe(true);
    expect(isClickbait('Bioluminescence in the deep ocean')).toBe(false);
  });

  it('scores factual confidence from research claims', () => {
    const candidates = generateTitleCandidates({ script, research });
    const top = rankTitleCandidates(candidates)[0];
    expect(top).toBeDefined();
    expect(top!.factualConfidence).toBeGreaterThan(0.8);
  });
});

describe('description generation', () => {
  it('builds a structured description from approved artifacts only', () => {
    const description = generateDescription({ script, research, timeline, channelName: 'Deep Currents', channelNiche: 'documentary' });
    expect(description.openingSummary).toContain('Bioluminescence');
    expect(description.keyTopics.length).toBeGreaterThan(0);
    expect(description.chapters.length).toBe(2);
    expect(description.sources[0]?.url).toBe('https://example.org/study');
    expect(description.text).toContain('Deep Currents');
    expect(description.text).toContain('Chapters:');
    expect(description.text.length).toBeLessThanOrEqual(5000);
  });

  it('never invents sources', () => {
    const description = generateDescription({ script, research, timeline, channelName: 'C', channelNiche: 'n', includeCta: false });
    for (const source of description.sources) {
      expect(source.url).toMatch(/^https?:\/\//);
      expect(source.label.length).toBeGreaterThan(0);
    }
    expect(description.cta).toBeUndefined();
  });
});

describe('chapters', () => {
  it('derives chronological chapters from the timeline narration', () => {
    const chapters = chaptersFromTimeline(timeline);
    expect(chapters.length).toBe(2);
    expect(chapters[0]?.startMs).toBe(0);
    expect(chapters[1]?.startMs).toBe(45000);
    expect(chapters[0]?.title).toContain('Deep water');
  });

  it('formats timestamps', () => {
    expect(formatTimestamp(0)).toBe('0:00');
    expect(formatTimestamp(65)).toBe('1:05');
    expect(formatTimestamp(3661)).toBe('1:01:01');
  });
});
