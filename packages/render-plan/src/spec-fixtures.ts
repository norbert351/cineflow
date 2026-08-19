import { channelConfigSchema, editPlanSchema, timelinePlanSchema } from '@cineflow/shared';
import type { ChannelConfig, EditPlan, TimelinePlan } from '@cineflow/shared';

export interface CompileFixtures {
  editPlan: EditPlan;
  timelinePlan: TimelinePlan;
  channel: ChannelConfig;
}

export async function makeFixtures(): Promise<CompileFixtures> {
  const channel = channelConfigSchema.parse({
    schemaVersion: '1.0.0',
    name: 'Test Channel',
    niche: 'science',
    brand: { name: 'Test Channel', colors: ['#ff00ff'], fonts: { heading: 'Inter', body: 'Inter' }, watermark: { enabled: false, position: 'bottom-right' } },
    voice: { provider: 'google-tts', voice: 'en-US-Wavenet-D', speed: 1, pitch: 0 },
    tone: { style: 'documentary', pacing: 'measured', language: 'en' },
    pacing: { retentionEventEverySec: 15, maxStaticVisualSec: 6 },
    visual: { kenBurns: { enabled: true, intensity: 0.002 }, diversity: { minUniqueAssets: 3, maxUsesPerAsset: 2 } },
    music: { provider: 'pixabay-music', defaultMood: 'ambient', duckingDb: 6 },
    captions: { enabled: true, style: 'bottom-center', maxCharsPerLine: 42 },
    thumbnail: { palette: 'channel', textStyle: 'bold headline' },
    qualityGate: { passThreshold: 8, maxRevisions: 3 },
    platform: { targets: ['youtube'] },
  });

  const timelinePlan = timelinePlanSchema.parse({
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
      durationMs: 10000,
    },
    tracks: [
      { id: 'video-1', kind: 'video', name: 'Video 1', index: 0 },
      { id: 'voiceover-1', kind: 'voiceover', name: 'Voiceover 1', index: 2 },
    ],
    layers: [{ id: 'video-base', name: 'Video Base', kind: 'video', trackId: 'video-1', startMs: 0, endMs: 10000, priority: 0 }],
    regions: [
      { id: 'region-sc1', kind: 'scene', startMs: 800, endMs: 5800, sceneId: 'sc1', assetRefs: ['a1'], label: 'sc1' },
      { id: 'region-hold-sc1', kind: 'hold', startMs: 800, endMs: 5800, sceneId: 'sc1', assetRefs: ['a1'], label: 'hold' },
      { id: 'region-sc2', kind: 'scene', startMs: 5800, endMs: 10800, sceneId: 'sc2', assetRefs: ['a2'], label: 'sc2' },
    ],
    cuePoints: [{ id: 'cue-1', kind: 'lower-third', sceneId: 'sc1', atMs: 1000, durationMs: 4000, priority: 1, label: 'title' }],
    transitions: [{ id: 't1', fromSceneId: 'sc1', toSceneId: 'sc2', type: 'cross-dissolve', durationMs: 500, boundaryMs: 5800, overlapMs: 500 }],
    effects: [{ id: 'effect-sc1', kind: 'ken-burns', sceneId: 'sc1', startMs: 800, endMs: 5800, params: { intensity: 0.002 }, priority: 1 }],
    captions: { enabled: true, style: 'bottom-center', maxCharsPerLine: 42, entries: [{ id: 'cap-1', sentenceId: 's1', sceneId: 'sc1', groupId: 'cap-group-1', startMs: 800, endMs: 4000, text: 'Deep water hides strange lights', lines: ['Deep water hides', 'strange lights'] }] },
    graphics: { entries: [{ id: 'g1', kind: 'lower-third', sceneId: 'sc1', startMs: 1000, endMs: 5000, cueRef: 'cue-1', config: { text: 'Deep Currents', font: 'Inter', color: '#ffffff', position: 'bottom-left', animation: 'fade-in' } }] },
    synchronization: {
      narration: [
        { sentenceId: 's1', chapterId: 'chapter-1', sceneId: 'sc1', text: 'Deep water hides strange lights.', startMs: 800, endMs: 4000, wpm: 90 },
        { sentenceId: 's2', chapterId: 'chapter-2', sceneId: 'sc2', text: 'Some creatures make their own.', startMs: 5800, endMs: 10800, wpm: 90 },
      ],
      music: [],
      sfx: [],
      silence: [],
    },
    validation: { passed: true, issues: [] },
    confidence: {
      overall: 0.95,
      scores: { synchronization: 0.95, continuity: 0.95, timelineEfficiency: 0.95, captionTiming: 0.95, graphicTiming: 0.95, visualRhythm: 0.9, audioRhythm: 0.9, scenePacing: 0.9, completeness: 0.95 },
      revision: 0,
    },
  });

  const editPlan = editPlanSchema.parse({
    schemaVersion: '1.0.0',
    editPlanId: 'edit-timeline-1-v1',
    timelineId: 'timeline-1',
    scriptId: 'script-1',
    editVersion: 1,
    sourceRefs: { scenePlan: '1.0.0', visualPlan: '1.0.0', timelinePlan: '1.0.0' },
    decisions: [
      { decisionId: 'dec-1', type: 'transition', regionId: 'region-sc2', reason: 'chapter boundary dissolve', source: 'transition-director', priority: 0.8, confidence: 0.9, expectedEffect: 'smooth chapter change', dependencies: [], params: { transition: 'cross-dissolve', durationMs: 500 } },
      { decisionId: 'dec-2', type: 'motion', regionId: 'region-sc1', sceneId: 'sc1', reason: 'image hold needs subtle life', source: 'motion-director', priority: 0.5, confidence: 0.8, expectedEffect: 'subtle movement', dependencies: [], params: {} },
    ],
    rhythmMap: { metrics: { averageShotDurationMs: 5000, shotDurationVarianceMs: 0, cutFrequencyPerMin: 12, sceneCount: 2, sceneDensityPerMin: 24, narrationDensityWpm: 100, informationDensity: 0.4, visualChangeFrequencyPerMin: 12, emotionalIntensity: 0.5 }, issues: [] },
    transitionMap: { entries: [{ transitionId: 'transition-sc1-sc2', regionId: 'region-sc2', fromSceneId: 'sc1', toSceneId: 'sc2', type: 'cross-dissolve', durationMs: 500, reason: 'chapter boundary', confidence: 0.9, patternVariant: 0 }] },
    motionMap: { entries: [{ motionId: 'motion-sc1-ken-burns', regionId: 'region-sc1', sceneId: 'sc1', kind: 'ken-burns', startMs: 800, endMs: 5800, intensity: 0.3, reason: 'image hold needs subtle life', confidence: 0.8, params: {} }] },
    attentionMap: { risks: [], predictedRetention: 0.9 },
    audioInteractionMap: { entries: [] },
    revisionHistory: { entries: [] },
    beats: [],
    boredomMetrics: { visualVariety: 0.9, assetNovelty: 0.9, shotVariety: 0.9, shotDurationVariance: 0.5, motionVariety: 0.9, audioVariety: 0.9, transitionVariety: 0.9, chapterProgression: 0.9, openingStrength: 0.9, repetitionRate: 0.1 },
    openingAlignment: { checked: true, passed: true, detail: 'fixture opening aligns', issues: [] },
    qualityScore: 0.9,
    confidence: 0.9,
    approvalStatus: 'approved',
    review: { schemaVersion: '1.0.0', editVersion: 1, scores: { narrationAlignment: 1, pacing: 1, rhythm: 1, visualDiversity: 1, continuity: 1, emotionalAlignment: 1, transitionQuality: 1, motionQuality: 1, attentionRisk: 1, effectDiscipline: 1, audioInteraction: 1, blueprintCompliance: 1, timelineIntegrity: 1 }, overall: 0.92, issues: [], passed: true, revision: 0 },
  });

  return { editPlan, timelinePlan, channel };
}
