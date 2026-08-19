/**
 * Contract-valid fixture payloads for every registered output contract, used
 * by the end-to-end test that runs the committed longform.v1 workflow through
 * the engine. Each builder returns a payload that passes the corresponding
 * Zod schema in packages/shared.
 */

import { passVerdict } from './helpers.js';

export function researchOutput(): Record<string, unknown> {
  return {
    schemaVersion: '1.0.0',
    summary: 'verified evidence base for the production',
    narrativeArc: ['opening', 'deep-dive', 'close'],
    keyFacts: [
      {
        claim: 'the topic is well documented',
        confidence: 'high',
        sourceRefs: [{ source: 'archive', url: 'https://example.com/source', accessedAt: '2026-08-05T00:00:00.000Z', type: 'primary' }],
      },
    ],
    controversies: [],
    topicOptions: [
      { title: 't1', hook: 'h1', curiosity: 8, uniqueness: 8, visualPotential: 8, rationale: 'r' },
      { title: 't2', hook: 'h2', curiosity: 7, uniqueness: 7, visualPotential: 7, rationale: 'r' },
      { title: 't3', hook: 'h3', curiosity: 6, uniqueness: 6, visualPotential: 6, rationale: 'r' },
    ],
  };
}

export function scriptOutput(): Record<string, unknown> {
  return {
    schemaVersion: '1.0.0',
    topic: 'deep ocean trenches',
    title: 'Deep Currents: What Lies Beneath',
    alternativeTitles: ['The Dark Ocean'],
    selectedHook: {
      id: 'hook-question',
      type: 'question',
      text: 'What lies beneath the deep ocean?',
      curiosity: 0.9,
      novelty: 0.7,
      retention: 0.8,
      audienceFit: 0.8,
      overall: 0.82,
      sourceIds: ['claim-fact-0'],
    },
    hook: 'What lies beneath the deep ocean?',
    estimatedDurationSec: 660,
    wordCount: 1200,
    readingTimeSec: 480,
    narration: [
      {
        chapterId: 'chapter-1',
        title: 'Origins',
        paragraphs: [
          {
            text: 'The deep ocean trenches hold some of the most extreme environments on Earth.',
            sourceIds: ['claim-fact-0'],
            visualCues: ['trench floor'],
          },
        ],
      },
    ],
    chapterBreakdown: [
      {
        id: 'chapter-1',
        title: 'Origins',
        goal: 'hook the viewer',
        keyFacts: ['claim-fact-0'],
        visualOpportunities: ['trench floor'],
        narrationGoal: 'open with a strong question',
        emotionalObjective: 'curiosity',
        expectedDurationSec: 300,
        transition: 'From there we go deeper.',
      },
    ],
    storyBeats: [
      {
        id: 'beat-1',
        type: 'opening',
        label: 'Opening',
        intent: 'grab attention',
        sourceIds: ['claim-fact-0'],
      },
    ],
    visualCues: ['trench floor'],
    citationReferences: ['source-1'],
    transitionNotes: ['From there we go deeper.'],
    musicSuggestions: ['ambient strings'],
    emotionalCurve: [{ label: 'curiosity', intensity: 0.8 }],
    seoKeywords: ['deep ocean', 'trenches'],
    thumbnailIdeas: ['trench floor at dawn'],
    confidence: 0.78,
  };
}

export function seoOutput(): Record<string, unknown> {
  return {
    schemaVersion: '1.0.0',
    title: 'Deep Currents: What Lies Beneath',
    description: 'd',
    tags: [],
    chapters: [],
    category: 'education',
    keywords: [],
    hashtags: [],
    endScreen: { type: 'subscribe' },
  };
}

export function creativeDirectionOutput(): Record<string, unknown> {
  return {
    schemaVersion: '1.0.0',
    scriptId: 'deep ocean trenches',
    openingEmotion: 'curiosity',
    primaryEmotion: 'wonder',
    secondaryEmotion: 'mystery',
    endingEmotion: 'satisfaction',
    narrativeArc: ['curiosity', 'discovery', 'escalation', 'reveal', 'reflection', 'resolution'],
    emotionTimeline: [
      {
        chapterId: 'chapter-1',
        primary: 'curiosity',
        secondary: 'mystery',
        energy: 0.6,
        intensity: 0.7,
        viewerExpectation: 'learn what lives down there',
        transitionEmotion: 'wonder',
      },
    ],
    retentionTimeline: [
      { chapterId: 'chapter-1', risk: 'low', predictedDropOff: 0.1, reason: 'strong hook', recommendation: 'keep the pace' },
    ],
    chapterEnergy: [{ chapterId: 'chapter-1', mode: 'steady', energy: 0.6, sentenceLength: 'medium', density: 0.5 }],
    revealPlan: {
      questions: ['What lies beneath the deep ocean?'],
      mysteries: [],
      delayedReveals: [],
      payoffs: [],
      conflict: [],
      resolution: 'the closing takeaway',
    },
    transitionPlan: [],
    musicDirection: 'orchestral, rising into the reveal',
    silencePlan: [],
    visualDensityTargets: [{ chapterId: 'chapter-1', density: 0.5 }],
    audienceJourney: ['curious'],
    creativeConfidence: 0.8,
  };
}

export function scenePlanningOutput(): Record<string, unknown> {
  return {
    schemaVersion: '1.0.0',
    scriptId: 'deep ocean trenches',
    scenes: [
      {
        id: 'scene-1',
        narrationRef: 'chapter-1:para-0',
        startTimeSec: 0,
        endTimeSec: 12,
        estimatedDurationSec: 12,
        narrativePurpose: 'establish the subject and the stakes',
        viewerObjective: 'form a mental picture of the subject',
        emotion: 'curiosity',
        energy: 0.6,
        revealStage: 'setup',
        visualGoal: 'show the trench in context',
        primarySubject: 'the trench',
        secondarySubject: '',
        action: 'slow pan over the subject',
        location: 'the deep ocean',
        historicalPeriod: '',
        timeOfDay: 'unknown',
        requiredVisualType: 'stock-video',
        visualComplexity: 0.5,
        expectedMotion: 'smooth pan',
        cameraLanguage: 'wide-shot',
        transitionStyle: 'hard-cut',
        soundPriority: 'medium',
        musicIntensity: 0.5,
        silenceOpportunity: false,
        graphicOpportunity: true,
        expectedVisualDensity: 0.5,
        sceneConfidence: 0.8,
        composition: {
          subjectPlacement: 'center',
          negativeSpace: 0.6,
          focusDirection: 'screen-right',
          depth: 0.8,
          foreground: 'framing arch',
          background: 'the deep ocean',
          visualHierarchy: 'environment leads, subject anchored center',
        },
      },
    ],
    storyboard: [
      {
        sceneId: 'scene-1',
        purpose: 'establish the subject and the stakes',
        visualDescription: 'show the trench in context. the trench slow pan over the subject in the deep ocean.',
        cameraDirection: 'wide shot, smooth pan',
        motionIntent: 'slow pan over the subject',
        transition: 'hard-cut',
        timing: '12s steady',
        expectedAssets: ['stock video of the trench'],
        graphicPlaceholders: ['location label', 'subject name overlay'],
        audioNotes: 'balanced, music at 50%. smooth pan under the narration.',
      },
    ],
    continuity: { violations: [], passed: true },
    timing: [{ sceneId: 'scene-1', durationSec: 12, attentionCurve: 'hold' }],
    totalDurationSec: 12,
    sceneConfidence: 0.8,
  };
}

export function visualDirectionOutput(): Record<string, unknown> {
  return {
    schemaVersion: '1.0.0',
    scriptId: 'deep-ocean-trench',
    directives: [
      {
        sceneId: 'scene-1',
        narrationRef: 'chapter-1:para-0',
        emotion: 'curiosity',
        camera: 'push-in',
        cameraIntent: 'push-in with a slow push over the trench wall',
        visualStyle: 'atmospheric',
        durationSec: 12,
        transition: 'fade',
        assetQueries: ['deep ocean trench'],
        music: 'ambient',
        ambient: [],
        reasoning: {
          primaryVisualObjective: 'establish',
          supportingVisuals: ['bioluminescent plankton'],
          motionIntent: 'slow push over the subject',
          historicalAuthenticity: 0.2,
          expectedRealism: 1,
          animationOpportunity: false,
          diagramOpportunity: false,
          mapOpportunity: false,
          infographicOpportunity: false,
          coverage: 'macro',
          requiredBroll: ['plankton bloom'],
          expectedEmotionalImpact: 'awe at the scale of the trench',
        },
        motionNotes: 'slow push, subject centered, deep negative space',
        graphicOpportunities: ['location label', 'depth marker'],
      },
    ],
    visualMemory: { assetUses: {}, maxUsesPerAsset: 3 },
  };
}

export function assetSelectionOutput(): Record<string, unknown> {
  const candidate = {
    asset: {
      provider: 'pexels',
      providerItemId: 'a1',
      kind: 'video',
      url: 'https://example.com/a1.mp4',
      downloadUrl: 'https://example.com/a1.mp4',
      license: 'free',
      author: 'depth lab',
      width: 1920,
      height: 1080,
      durationMs: 12000,
      tags: ['deep ocean', 'trench'],
      score: 8,
    },
    query: 'deep ocean trench',
    source: 'stock',
    score: {
      overall: 8.2,
      narrationMatch: 8, semanticRelevance: 8, narrationAlignment: 8, storyImportance: 8, novelty: 8, temporalFit: 8,
      visualQuality: 9,
      authenticity: 7,
      motionQuality: 9,
      emotionalFit: 8,
      technicalQuality: 9,
      licenseConfidence: 9,
      providerConfidence: 9,
      generationCost: 9,
    },
    rationale: 'tag overlap with scene subject',
  };
  return {
    schemaVersion: '1.0.0',
    scriptId: 'deep-ocean-trench',
    scenes: [
      {
        sceneId: 'scene-1',
        cameraIntent: 'push-in with a slow push over the trench wall',
        visualStyle: 'atmospheric',
        motionNotes: 'slow push, subject centered, deep negative space',
        expectedDurationSec: 12,
        transition: 'fade',
        graphicOpportunities: ['location label', 'depth marker'],
        selectedAssets: [candidate],
        alternativeAssets: [],
        fallbackAssets: [],
        licenseMetadata: [
          { license: 'free', commercialUse: true, attributionRequired: false, aiGenerationAllowed: true, verified: true },
        ],
        generationDecisions: [],
        confidence: 0.85,
      },
    ],
    visualMemory: { assetUses: { 'pexels:a1': 1 }, maxUsesPerAsset: 3 },
    overallConfidence: 0.85,
  };
}

export function timelinePlanningOutput(): Record<string, unknown> {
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
      durationMs: 32000,
    },
    tracks: [
      { id: 'video-1', kind: 'video', name: 'Video 1', index: 0, visible: true, locked: false, muted: false },
      { id: 'voiceover-1', kind: 'voiceover', name: 'Voiceover 1', index: 1, visible: true, locked: false, muted: false },
      { id: 'music-1', kind: 'music', name: 'Music 1', index: 2, visible: true, locked: false, muted: false },
      { id: 'graphics-1', kind: 'graphics', name: 'Graphics 1', index: 3, visible: true, locked: false, muted: false },
    ],
    layers: [
      { id: 'video-base', name: 'video-base', kind: 'video', trackId: 'video-1', startMs: 0, endMs: 32000, priority: 0, visible: true, opacity: 1, blendMode: 'normal', dependencies: [] },
      { id: 'voiceover-layer', name: 'voiceover-layer', kind: 'voiceover', trackId: 'voiceover-1', startMs: 0, endMs: 32000, priority: 1, visible: true, opacity: 1, blendMode: 'normal', dependencies: [] },
      { id: 'music-layer', name: 'music-layer', kind: 'music', trackId: 'music-1', startMs: 0, endMs: 32000, priority: 2, visible: true, opacity: 1, blendMode: 'normal', dependencies: [] },
      { id: 'graphics-base', name: 'graphics-base', kind: 'graphics', trackId: 'graphics-1', startMs: 0, endMs: 32000, priority: 40, visible: true, opacity: 1, blendMode: 'normal', dependencies: [] },
    ],
    regions: [
      { id: 'region-sc1', kind: 'scene', startMs: 800, endMs: 10800, sceneId: 'sc1', assetRefs: ['pexels:a1'], label: 'establish' },
      { id: 'region-sc2', kind: 'scene', startMs: 10800, endMs: 20800, sceneId: 'sc2', assetRefs: ['pexels:a2'], label: 'reveal' },
      { id: 'region-sc3', kind: 'scene', startMs: 20800, endMs: 30800, sceneId: 'sc3', assetRefs: ['pexels:a3'], label: 'resolve' },
      { id: 'region-post', kind: 'post-roll', startMs: 30800, endMs: 32000, assetRefs: [], label: 'freeze last frame' },
    ],
    cuePoints: [
      { id: 'sc1-lower-third-0', kind: 'lower-third', sceneId: 'sc1', atMs: 1400, durationMs: 4000, priority: 1, label: 'lower third: subject sc1' },
    ],
    transitions: [
      { id: 'transition-sc1-to-sc2', fromSceneId: 'sc1', toSceneId: 'sc2', type: 'cross-dissolve', durationMs: 600, boundaryMs: 10800, overlapMs: 600 },
      { id: 'transition-sc2-to-sc3', fromSceneId: 'sc2', toSceneId: 'sc3', type: 'hard-cut', durationMs: 0, boundaryMs: 20800, overlapMs: 0 },
    ],
    effects: [
      { id: 'sc1-zoom-0', kind: 'zoom', sceneId: 'sc1', assetRef: 'pexels:a1', startMs: 800, endMs: 10800, params: { direction: 'in', zoom: 1.1 }, keyframes: [], priority: 1 },
    ],
    captions: {
      enabled: true,
      style: 'bottom-center',
      maxCharsPerLine: 42,
      entries: [
        { id: 'caption-c1:s0', sentenceId: 'c1:s0', sceneId: 'sc1', groupId: 'sc1:g1', startMs: 800, endMs: 5000, text: 'The deep ocean hides many secrets.', lines: ['The deep ocean hides many secrets.'], highlightWords: ['secrets'], animationHint: 'fade', safeZone: 'bottom-center' },
      ],
    },
    graphics: {
      entries: [
        { id: 'gfx-sc1-lower-third-0', kind: 'lower-third', sceneId: 'sc1', cueRef: 'sc1-lower-third-0', startMs: 1400, endMs: 5400, config: { text: 'The Deep', font: 'Merriweather', color: '#0a3d62', position: 'bottom-left', animation: 'slide' } },
      ],
    },
    synchronization: {
      narration: [
        { sentenceId: 'c1:s0', chapterId: 'chapter-1', sceneId: 'sc1', text: 'The deep ocean hides many secrets.', startMs: 800, endMs: 5000, wpm: 150 },
        { sentenceId: 'c1:s1', chapterId: 'chapter-1', sceneId: 'sc1', text: 'Light fades quickly.', startMs: 5100, endMs: 7000, wpm: 150 },
        { sentenceId: 'c2:s0', chapterId: 'chapter-2', sceneId: 'sc2', text: 'Trenches carve the seafloor.', startMs: 10800, endMs: 15000, wpm: 150 },
      ],
      music: [
        { id: 'sync-music-sc1', kind: 'music', sceneId: 'sc1', startMs: 800, endMs: 10800, ref: 'music-1', label: 'intensity 0.50' },
        { id: 'sync-music-sc2', kind: 'music', sceneId: 'sc2', startMs: 10800, endMs: 20800, ref: 'music-1', label: 'intensity 0.50' },
        { id: 'sync-music-sc3', kind: 'music', sceneId: 'sc3', startMs: 20800, endMs: 30800, ref: 'music-1', label: 'intensity 0.50' },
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

export function audioPlanningOutput(): Record<string, unknown> {
  return {
    schemaVersion: '1.0.0',
    voiceover: { provider: 'elevenlabs', voice: 'narrator', lines: [{ sceneId: 'sc1', text: 'n' }] },
    music: [{ sceneRange: ['sc1', 'sc1'], cue: 'ambient', intensity: 'static', trackRef: 'm1', duckingDb: 6 }],
    sfx: [],
    levels: { voicePeakDb: -6, musicPeakDb: -12, integratedLoudnessLufs: -14 },
  };
}

export function motionGraphicsOutput(): Record<string, unknown> {
  return {
    schemaVersion: '1.0.0',
    captions: { enabled: true, style: 'bottom-center', font: 'Inter', maxCharsPerLine: 42 },
    graphics: [],
    watermark: { assetRef: 'w1', position: 'bottom-right', opacity: 0.6 },
  };
}

export function renderManifest(): Record<string, unknown> {
  return {
    schemaVersion: '1.0.0',
    template: 'documentary-16x9',
    output: { width: 1920, height: 1080, fps: 30 },
    scenes: [{ id: 'sc1', durationMs: 30000, transitionIn: 'fade', transitionOut: 'cut' }],
    timeline: [],
    assets: [{ id: 'a1', kind: 'video', objectKey: 'productions/p1/a1.mp4' }],
    audioTracks: [],
    captions: [],
    graphics: [],
    branding: { watermark: 'w1', position: 'bottom-right' },
  };
}

export function publishOutput(): Record<string, unknown> {
  return {
    schemaVersion: '1.0.0',
    platform: 'youtube',
    videoRef: 'v1',
    title: 'Deep Currents',
    description: 'd',
    tags: [],
    thumbnailRef: 't1',
    visibility: 'unlisted',
    playlistIds: [],
    publishResult: { externalId: 'ext1', externalUrl: 'https://example.com/v/1', status: 'published' },
  };
}

/** Opaque record for declared-but-unregistered executor outputs (render, export). */
export function opaqueRecord(): Record<string, unknown> {
  return { objectKey: 'productions/p1/final.mp4', bytes: 1024, checksum: 'abc123' };
}

export function editPlanningOutput(): Record<string, unknown> {
  return {
    schemaVersion: '1.0.0',
    editPlanId: 'edit-timeline-1-v1',
    timelineId: 'timeline-1',
    scriptId: 'script-1',
    editVersion: 1,
    sourceRefs: { scenePlan: '1.0.0', visualPlan: '1.0.0', timelinePlan: '1.0.0' },
    decisions: [
      { decisionId: 'dec-transition-1', type: 'transition', regionId: 'region-sc1', reason: 'chapter boundary dissolve', source: 'transition-director', priority: 0.8, confidence: 0.9, expectedEffect: 'smooth chapter change', dependencies: [], params: { transition: 'cross-dissolve', durationMs: 600 } },
      { decisionId: 'dec-motion-1', type: 'motion', regionId: 'region-sc1', sceneId: 'sc1', reason: 'image hold needs subtle life', source: 'motion-director', priority: 0.5, confidence: 0.8, expectedEffect: 'subtle movement', dependencies: [], params: {} },
    ],
    rhythmMap: {
      metrics: { averageShotDurationMs: 10000, shotDurationVarianceMs: 0, cutFrequencyPerMin: 3.75, sceneCount: 3, sceneDensityPerMin: 5.6, narrationDensityWpm: 34, informationDensity: 0.2, visualChangeFrequencyPerMin: 3.75, emotionalIntensity: 0.5 },
      issues: [],
    },
    transitionMap: { entries: [
      { transitionId: 'transition-1', regionId: 'region-sc2', fromSceneId: 'sc1', toSceneId: 'sc2', type: 'cross-dissolve', durationMs: 600, reason: 'chapter boundary', confidence: 0.9, patternVariant: 0 },
    ] },
    motionMap: { entries: [
      { motionId: 'motion-1', regionId: 'region-sc1', sceneId: 'sc1', kind: 'ken-burns', startMs: 800, endMs: 10800, intensity: 0.3, reason: 'image hold needs subtle life', confidence: 0.8, params: {} },
    ] },
    attentionMap: { risks: [], predictedRetention: 0.9 },
    audioInteractionMap: { entries: [
      { interactionId: 'audio-1', kind: 'voiceover-ducking', regionId: 'region-sc1', sceneId: 'sc1', startMs: 800, endMs: 5000, reason: 'music ducks under narration', confidence: 0.9, params: {} },
    ] },
    revisionHistory: { entries: [] },
    beats: [],
    boredomMetrics: { visualVariety: 0.9, assetNovelty: 0.9, shotVariety: 0.9, shotDurationVariance: 0.5, motionVariety: 0.9, audioVariety: 0.9, transitionVariety: 0.9, chapterProgression: 0.9, openingStrength: 0.9, repetitionRate: 0.1 },
    openingAlignment: { checked: true, passed: true, detail: 'fixture opening aligns', issues: [] },
    qualityScore: 0.9,
    confidence: 0.9,
    approvalStatus: 'approved',
    review: {
      schemaVersion: '1.0.0',
      editVersion: 1,
      scores: { narrationAlignment: 1, pacing: 1, rhythm: 1, visualDiversity: 1, continuity: 1, emotionalAlignment: 1, transitionQuality: 1, motionQuality: 1, attentionRisk: 1, effectDiscipline: 1, audioInteraction: 1, blueprintCompliance: 1, timelineIntegrity: 1 },
      overall: 1,
      issues: [],
      passed: true,
      revision: 0,
    },
  };
}

/**
 * Generic handlers that produce contract-valid output per stage for the
 * longform pipeline. Every stage maps to a canonical contract name; stages
 * without a registered schema produce opaque records.
 */
export function longformHandlers(extra?: { firstVerdict?: Record<string, unknown> }): Record<string, (ctx: { stage: string; revision: number }) => unknown> {
  const byContract: Record<string, () => Record<string, unknown>> = {
    'research-output.v1': researchOutput,
    'script-output.v1': scriptOutput,
    'seo-output.v1': seoOutput,
    'creative-direction-output.v1': creativeDirectionOutput,
    'scene-planning-output.v1': scenePlanningOutput,
    'visual-direction-output.v1': visualDirectionOutput,
    'asset-selection-output.v1': assetSelectionOutput,
    'timeline-planning-output.v1': timelinePlanningOutput,
    'audio-planning-output.v1': audioPlanningOutput,
    'motion-graphics-output.v1': motionGraphicsOutput,
    'thumbnail-output.v1': () => ({
      schemaVersion: '1.0.0',
      concept: 'deep ocean mystery',
      headline: 'Beneath the waves',
      composition: 'wide shot, subject right',
      palette: ['#000000'],
      titleText: 'Deep Currents',
    }),
    'render-manifest.v1': renderManifest,
    'edit-planning-output.v1': editPlanningOutput,
    'quality-verdict.v1': () => extra?.firstVerdict ?? passVerdict(),
    'publish-output.v1': publishOutput,
  };
  const call = (name: string): Record<string, unknown> => byContract[name]!();
  return {
    research: () => call('research-output.v1'),
    script: () => call('script-output.v1'),
    seo: () => call('seo-output.v1'),
    'creative-direction': () => call('creative-direction-output.v1'),
    'scene-planning': () => call('scene-planning-output.v1'),
    'visual-planning': () => call('visual-direction-output.v1'),
    thumbnail: () => call('thumbnail-output.v1'),
    'asset-collection': () => call('asset-selection-output.v1'),
    'timeline-planning': () => call('timeline-planning-output.v1'),
    'audio-planning': () => call('audio-planning-output.v1'),
    'motion-graphics': () => call('motion-graphics-output.v1'),
    editing: () => call('edit-planning-output.v1'),
    'quality-review': (ctx) => {
      // After a revision, pass on the next run.
      return ctx.stage === 'quality-review' && extra?.firstVerdict ? (ctx.revision > 0 ? passVerdict() : extra.firstVerdict) : call('quality-verdict.v1');
    },
    render: () => ({
      schemaVersion: '1.0.0',
      renderPlanId: 'render-plan-fixture',
      editPlanId: 'edit-fixture',
      timelineId: 'timeline-1',
      artifact: { path: '/tmp/fixture.mp4', sizeBytes: 1024, durationMs: 1000, resolution: { width: 1920, height: 1080 }, fps: 30, videoCodec: 'h264', audioStreams: [{ codec: 'aac', channels: 2, sampleRate: 48000 }], hasAudio: true },
      provider: { id: 'ffmpeg', version: '6.1.1', ffmpegVersion: '6.1.1' },
      render: { version: '11.0.0', durationMs: 1, startedAt: '2026-08-08T00:00:00.000Z', finishedAt: '2026-08-08T00:00:01.000Z' },
      validation: { passed: true, checks: [{ name: 'file-exists', passed: true, detail: 'fixture' }], checksums: { sha256: 'a'.repeat(64) }, blackFrames: 0, corruptedFrames: 0, clippedSamples: 0 },
      reproducibility: { editPlanHash: 'a'.repeat(64), renderPlanHash: 'b'.repeat(64), assetHashes: {}, configurationHash: 'c'.repeat(64), timestamp: '2026-08-08T00:00:01.000Z' },
    }),
    export: () => opaqueRecord(),
    publish: () => call('publish-output.v1'),
  };
}
