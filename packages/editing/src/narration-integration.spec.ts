import { describe, expect, it, vi } from 'vitest';
import type { ChannelConfig, CreativeBlueprint, ScenePlan, SceneShot, ScriptReport, VisualPlan } from '@cineflow/shared';
import { buildTimelinePlan } from '@cineflow/timeline';
import { buildEditPlan } from './director.js';
import { VoiceboxProvider } from '@cineflow/providers';

/**
 * Integration test: ScriptReport → TTS → NarrationAudio → Timeline → EditPlan.
 *
 * Proves the editor uses the ACTUAL narration duration. The TTS layer
 * (mocked VoiceboxProvider) returns measured audio timing; the timeline sync
 * map must place sentences using that measured timing, NOT the WPM estimate.
 * The EditPlan must then carry the resulting sync (narration beats) intact.
 */

const CHANNEL: ChannelConfig = {
  schemaVersion: '1.0.0',
  name: 'deep-ocean',
  niche: 'ocean mysteries',
  brand: { name: 'Deep Ocean', colors: ['#0a3d62'], fonts: { heading: 'Merriweather', body: 'Inter' }, watermark: { enabled: true, position: 'bottom-right' } },
  voice: { provider: 'voicebox', voice: 'narrator', speed: 1, pitch: 0 },
  tone: { style: 'documentary', pacing: 'measured', language: 'en' },
  pacing: { retentionEventEverySec: 15, maxStaticVisualSec: 8 },
  visual: { kenBurns: { enabled: true, intensity: 0.002 }, diversity: { minUniqueAssets: 20, maxUsesPerAsset: 3 } },
  music: { provider: 'pixabay-music', defaultMood: 'mysterious', duckingDb: 6 },
  captions: { enabled: true, style: 'bottom-center', maxCharsPerLine: 42 },
  thumbnail: { palette: 'channel', textStyle: 'bold headline' },
  qualityGate: { passThreshold: 8, maxRevisions: 3 },
  platform: { targets: ['youtube'] },
};

const PROFILES = JSON.stringify([{ id: 'prof-1', name: 'narrator', voice_type: 'cloned', preset_engine: 'qwen' }]);

/** One chapter of narration, with a FIXED measured audio duration (sec). */
const MEASURED_DURATION_SEC = 8.5; // actual audio says 8.5s; WPM estimate would differ

function script(): ScriptReport {
  return {
    schemaVersion: '1.0.0',
    topic: 'ocean',
    title: 'Deep Ocean',
    alternativeTitles: [],
    selectedHook: { id: 'h1', type: 'question', text: 'q', curiosity: 0.8, novelty: 0.7, retention: 0.8, audienceFit: 0.8, overall: 0.8, sourceIds: [] },
    hook: 'q',
    estimatedDurationSec: 30,
    wordCount: 40,
    readingTimeSec: 16,
    narration: [
      { chapterId: 'chapter-1', title: 'The Deep', paragraphs: [{ text: 'The deep ocean hides many secrets. Light fades quickly.', sourceIds: [], visualCues: [] }] },
    ],
    chapterBreakdown: [
      { id: 'chapter-1', title: 'The Deep', goal: 'g', keyFacts: [], visualOpportunities: [], narrationGoal: 'n', emotionalObjective: 'e', expectedDurationSec: 10, transition: 'fade' },
    ],
    storyBeats: [{ id: 'b1', type: 'opening', label: 'open', intent: 'x', sourceIds: [] }],
    visualCues: [],
    citationReferences: [],
    transitionNotes: [],
    musicSuggestions: [],
    emotionalCurve: [{ label: 'curiosity', intensity: 0.8 }],
    seoKeywords: [],
    thumbnailIdeas: [],
    confidence: 0.9,
  };
}

function sceneShot(id: string): SceneShot {
  return {
    id,
    narrationRef: 'chapter-1',
    startTimeSec: 0,
    endTimeSec: 12,
    estimatedDurationSec: 12,
    narrativePurpose: 'establish',
    viewerObjective: 'understand',
    emotion: 'curiosity',
    energy: 0.6,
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

function scenePlan(scenes: SceneShot[]): ScenePlan {
  return {
    schemaVersion: '1.0.0',
    scriptId: 'script-1',
    scenes,
    storyboard: [{ sceneId: scenes[0]!.id, purpose: 'establish', visualDescription: 'x', cameraDirection: 'y', motionIntent: 'z', transition: 'hard-cut', timing: '3s', expectedAssets: [], graphicPlaceholders: [], audioNotes: 'a' }],
    continuity: { violations: [], passed: true },
    timing: scenes.map((scene) => ({ sceneId: scene.id, durationSec: 12, attentionCurve: 'hold' as const })),
    totalDurationSec: scenes.length * 12,
    sceneConfidence: 0.9,
  };
}

function visualScene(id: string): VisualPlan['scenes'][number] {
  return {
    sceneId: id,
    cameraIntent: 'slow push in',
    visualStyle: 'documentary',
    motionNotes: 'steady',
    expectedDurationSec: 12,
    transition: 'hard-cut',
    graphicOpportunities: [],
    selectedAssets: [{
      asset: { provider: 'pexels' as const, providerItemId: `a-${id}`, kind: 'video' as const, url: `https://example.com/${id}.mp4`, license: 'free' as const, score: 8, tags: [], durationMs: 8000 },
      query: 'ocean', source: 'stock' as const,
      score: { overall: 8, narrationMatch: 8, semanticRelevance: 8, narrationAlignment: 8, storyImportance: 8, novelty: 8, temporalFit: 8, visualQuality: 8, authenticity: 8, motionQuality: 8, emotionalFit: 8, technicalQuality: 8, licenseConfidence: 8, providerConfidence: 8, generationCost: 10 },
      rationale: 'fits',
    }],
    alternativeAssets: [],
    fallbackAssets: [],
    licenseMetadata: [{ license: 'free' as const, commercialUse: true, attributionRequired: false, aiGenerationAllowed: true, verified: true }],
    generationDecisions: [],
    confidence: 0.9,
  };
}

function visualPlan(scenes: VisualPlan['scenes'][number][]): VisualPlan {
  return {
    schemaVersion: '1.0.0',
    scriptId: 'script-1',
    scenes,
    visualMemory: { assetUses: {}, maxUsesPerAsset: 3 },
    overallConfidence: 0.9,
  };
}

function blueprint(): CreativeBlueprint {
  return {
    schemaVersion: '1.0.0',
    scriptId: 'script-1',
    openingEmotion: 'curiosity',
    primaryEmotion: 'curiosity',
    secondaryEmotion: 'wonder',
    endingEmotion: 'satisfaction',
    narrativeArc: ['curiosity'],
    audienceJourney: ['curious', 'engaged', 'surprised', 'satisfied'],
    emotionTimeline: [{ chapterId: 'chapter-1', primary: 'curiosity', secondary: 'wonder', energy: 0.6, intensity: 0.8, viewerExpectation: 'see the deep', transitionEmotion: 'wonder' }],
    retentionTimeline: [],
    chapterEnergy: [{ chapterId: 'chapter-1', mode: 'steady', energy: 0.5, sentenceLength: 'medium', density: 0.5 }],
    revealPlan: { questions: [], mysteries: [], delayedReveals: [], payoffs: [], conflict: [], resolution: 'satisfied' },
    transitionPlan: [],
    musicDirection: 'mysterious',
    silencePlan: [],
    visualDensityTargets: [{ chapterId: 'chapter-1', density: 0.5 }],
    creativeConfidence: 0.9,
  };
}

/** Mocked Voicebox service: returns measured audio for any text. */
function voiceboxFetch(durationSec: number) {
  return vi.fn(async (input: string | URL | Request) => {
    const url = String(input);
    if (url.endsWith('/health')) return new Response('{}', { status: 200 });
    if (url.endsWith('/profiles')) return new Response(PROFILES, { status: 200 });
    if (url.endsWith('/generate')) return new Response(JSON.stringify({ id: 'gen-1' }), { status: 200 });
    if (url.includes('/status')) {
      return new Response(`data: ${JSON.stringify({ id: 'gen-1', status: 'completed', duration: durationSec })}\n\n`, { status: 200 });
    }
    if (url.includes('/audio/')) {
      return new Response(new Uint8Array([1, 2, 3]) as never, { status: 200 });
    }
    throw new Error(`unexpected url: ${url}`);
  });
}

describe('narration duration drives the editorial timeline (integration)', () => {
  it('places narration sentences using the ACTUAL measured audio duration', async () => {
    // 1. TTS: synthesize the approved script narration through Voicebox.
    const provider = new VoiceboxProvider({ defaultProfile: 'narrator' }, { fetchImpl: voiceboxFetch(MEASURED_DURATION_SEC) as unknown as typeof fetch, maxAttempts: 1 });
    const narrationText = 'The deep ocean hides many secrets. Light fades quickly.';
    const audio = await provider.synthesize({ text: narrationText, tenantId: 'tenant-a' });
    expect(audio.durationMs).toBe(8500);

    // 2. Timeline: measured narration is the timing authority.
    const timeline = buildTimelinePlan({
      channel: CHANNEL,
      script: script(),
      scenePlan: scenePlan([sceneShot('sc1')]),
      visualPlan: visualPlan([visualScene('sc1')]),
      narrationAudio: [{ chapterId: 'chapter-1', durationMs: audio.durationMs ?? 0 }],
    });

    // The chapter narration must span the measured 8.5s, not the scene
    // duration (12s) or a WPM estimate.
    const syncNarration = timeline.synchronization.narration;
    expect(syncNarration.length).toBeGreaterThan(0);
    const totalSpanMs = syncNarration.reduce((sum, entry) => sum + (entry.endMs - entry.startMs), 0);
    expect(totalSpanMs).toBeGreaterThan(8000);
    expect(totalSpanMs).toBeLessThanOrEqual(9000);
    // The measured wpm reflects the ACTUAL audio, not a fixed 150 default.
    for (const entry of syncNarration) {
      expect(entry.wpm).toBeGreaterThan(0);
      expect(entry.wpm).not.toBe(150);
    }

    // 3. EditPlan: the sync (and thus the measured timing) survives into the edit.
    const editPlan = buildEditPlan({ channel: CHANNEL, script: script(), creativeBlueprint: blueprint(), scenePlan: scenePlan([sceneShot('sc1')]), visualPlan: visualPlan([visualScene('sc1')]), timelinePlan: timeline });
    expect(editPlan.timelineId).toBe(timeline.planId);
    expect(editPlan.schemaVersion).toBe('1.0.0');
  });

  it('falls back to WPM estimation only when no measured narration exists', () => {
    const timeline = buildTimelinePlan({
      channel: CHANNEL,
      script: script(),
      scenePlan: scenePlan([sceneShot('sc1')]),
      visualPlan: visualPlan([visualScene('sc1')]),
    });
    const syncNarration = timeline.synchronization.narration;
    expect(syncNarration.length).toBeGreaterThan(0);
    // Without measured audio the scene span (12s) drives the placement.
    const totalSpanMs = syncNarration.reduce((sum, entry) => sum + (entry.endMs - entry.startMs), 0);
    expect(totalSpanMs).toBeGreaterThan(11000);
  });
});
