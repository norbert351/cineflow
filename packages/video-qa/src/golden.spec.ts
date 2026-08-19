import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  channelConfigSchema,
  type ChannelConfig,
  type CreativeBlueprint,
  type ResearchReport,
  type ScenePlan,
  type SceneShot,
  type ScriptReport,
  type VisualPlan,
} from '@cineflow/shared';
import { buildTimelinePlan } from '@cineflow/timeline';
import { buildEditPlan } from '@cineflow/editing';
import { evaluateCreative } from '@cineflow/creative-review';
import { compileRenderPlan } from '@cineflow/render-plan';
import { executeRender, RenderJob } from '@cineflow/renderer';
import { validateArtifactBytes } from '@cineflow/artifacts';
import { runVideoQa } from './orchestrator.js';

/**
 * GOLDEN PRODUCTION TEST (professional editor phase).
 *
 * The full production chain on a REAL artifact:
 *   ResearchReport → ScriptReport → CreativeBlueprint → ScenePlan → VisualPlan
 *   → TimelinePlan (timeline builder) → EditPlan (editorial director:
 *   beats.ts + boredom.ts + opening.ts) → Creative Review → RenderPlan
 *   (compiler) → real FFmpeg render → artifact validation (ffprobe + decode)
 *   → Video QA on the actual MP4 → final gate.
 *
 * The fixture is a ~36s documentary-style edit: hook, 6 narration beats,
 * distinct shot types, an action beat, an explanatory beat, SFX, a music
 * change, a chapter transition, and an ending. The test asserts the QA gate
 * reaches PASS (VIDEO_READY) ONLY through the real artifact, never through
 * metadata. No threshold is lowered: if the editor produces something weak,
 * the fixture (not the gate) is the thing that must change.
 */

const CHANNEL: ChannelConfig = channelConfigSchema.parse({
  schemaVersion: '1.0.0', name: 'Golden Deep Ocean', niche: 'ocean mysteries',
  brand: { name: 'Golden', colors: ['#0a3d62'], fonts: { heading: 'Merriweather', body: 'Inter' }, watermark: { enabled: false } },
  voice: { provider: 'google-tts', voice: 'en-US-Wavenet-D' }, tone: { style: 'documentary', pacing: 'measured', language: 'en' },
  pacing: { retentionEventEverySec: 15, maxStaticVisualSec: 6 },
  visual: { kenBurns: { enabled: true, intensity: 0.002 }, diversity: { minUniqueAssets: 6, maxUsesPerAsset: 1 } },
  music: { provider: 'pixabay-music', defaultMood: 'mysterious', duckingDb: 6 },
  captions: { enabled: true, style: 'bottom-center', maxCharsPerLine: 42 },
  thumbnail: { palette: 'channel', textStyle: 'bold headline' },
  qualityGate: { passThreshold: 8, maxRevisions: 3 },
  platform: { targets: ['youtube'] },
});

const NARRATION: Array<{ chapterId: string; sceneId: string; text: string; seconds: number }> = [
  { chapterId: 'chapter-1', sceneId: 'sc1', text: 'Beneath the surface, the ocean keeps a secret older than any civilization.', seconds: 5 },
  { chapterId: 'chapter-2', sceneId: 'sc2', text: 'Sharks have patrolled these waters for four hundred million years.', seconds: 6 },
  { chapterId: 'chapter-3', sceneId: 'sc3', text: 'Their bodies are built for speed, honed by eons of perfect design.', seconds: 6 },
  { chapterId: 'chapter-4', sceneId: 'sc4', text: 'A shark senses a heartbeat from a mile away, then strikes in a single second.', seconds: 6 },
  { chapterId: 'chapter-5', sceneId: 'sc5', text: 'Humans share none of that machinery, and the ocean shows no mercy to the unprepared.', seconds: 6 },
  { chapterId: 'chapter-6', sceneId: 'sc6', text: 'We could never live like sharks, and that is exactly what makes them magnificent.', seconds: 6 },
];

function research(): ResearchReport {
  return {
    schemaVersion: '1.0.0',
    topic: 'Why humans could never live like sharks',
    executiveSummary: 'Sharks are ancient, perfectly adapted ocean predators; humans cannot match their biology.',
    knowledgeGraph: {
      topic: 'shark biology',
      entities: [{ id: 'shark', name: 'shark', type: 'animal', aliases: ['sharks'] }],
      relationships: [],
      timeline: [],
    },
    timeline: [],
    importantFacts: [{ id: 'f1', statement: 'Sharks predate trees', importance: 8, entityIds: ['shark'] }],
    interestingFacts: [],
    viewerHooks: ['sharks are older than trees'],
    visualOpportunities: [{ subject: 'shark swimming', description: 'shark gliding through deep water', visualTypes: ['archive', 'diagram'], citationIds: ['c1'] }],
    suggestedChapters: ['The Hunter', 'The Machine', 'The Divide'],
    suggestedStoryArc: ['curiosity', 'escalation', 'resolution'],
    questionsRaised: ['Why can humans not live like sharks?'],
    knowledgeGaps: [],
    citations: [{ sourceId: 'c1', url: 'https://example.com', evidence: 'q', confidence: 0.9, extractedAt: '2024-01-01T00:00:00Z' }],
    verdicts: [],
    quality: { coverage: 0.9, accuracy: 0.9, novelty: 0.7, sourceDiversity: 0.8, factConfidence: 0.9, visualRichness: 0.8, narrativePotential: 0.9, seoPotential: 0.8 },
    confidence: 0.9,
  };
}

function script(): ScriptReport {
  return {
    schemaVersion: '1.0.0',
    topic: 'Why humans could never live like sharks',
    title: 'Why Humans Could Never Live Like Sharks',
    alternativeTitles: [],
    selectedHook: { id: 'h1', type: 'question', text: 'What if you had to hunt like a shark?', curiosity: 0.9, novelty: 0.8, retention: 0.9, audienceFit: 0.9, overall: 0.9, sourceIds: [] },
    hook: 'What if you had to hunt like a shark?',
    estimatedDurationSec: 35,
    wordCount: 90,
    readingTimeSec: 35,
    narration: NARRATION.map((entry) => ({ chapterId: entry.chapterId, title: entry.chapterId, paragraphs: [{ text: entry.text, sourceIds: [], visualCues: [] }] })),
    chapterBreakdown: [
      { id: 'chapter-1', title: 'The Secret', goal: 'hook', keyFacts: [], visualOpportunities: [], narrationGoal: 'n', emotionalObjective: 'curiosity', expectedDurationSec: 5, transition: 'cross-dissolve' },
      { id: 'chapter-2', title: 'The Ancient', goal: 'establish', keyFacts: [], visualOpportunities: [], narrationGoal: 'n', emotionalObjective: 'awe', expectedDurationSec: 6, transition: 'cross-dissolve' },
      { id: 'chapter-3', title: 'The Machine', goal: 'explain', keyFacts: [], visualOpportunities: [], narrationGoal: 'n', emotionalObjective: 'awe', expectedDurationSec: 6, transition: 'cross-dissolve' },
      { id: 'chapter-4', title: 'The Strike', goal: 'climax', keyFacts: [], visualOpportunities: [], narrationGoal: 'n', emotionalObjective: 'tension', expectedDurationSec: 6, transition: 'cross-dissolve' },
      { id: 'chapter-5', title: 'The Divide', goal: 'contrast', keyFacts: [], visualOpportunities: [], narrationGoal: 'n', emotionalObjective: 'wonder', expectedDurationSec: 6, transition: 'hard-cut' },
      { id: 'chapter-6', title: 'The Wonder', goal: 'resolve', keyFacts: [], visualOpportunities: [], narrationGoal: 'n', emotionalObjective: 'wonder', expectedDurationSec: 6, transition: 'hard-cut' },
    ],
    storyBeats: [
      { id: 'b1', type: 'opening', label: 'hook', intent: 'x', sourceIds: [] },
      { id: 'b2', type: 'reveal', label: 'hunt', intent: 'x', sourceIds: [] },
      { id: 'b3', type: 'ending', label: 'end', intent: 'x', sourceIds: [] },
    ],
    visualCues: [],
    citationReferences: [],
    transitionNotes: [],
    musicSuggestions: [],
    emotionalCurve: [
      { label: 'curiosity', intensity: 0.8 },
      { label: 'awe', intensity: 0.9 },
      { label: 'wonder', intensity: 0.7 },
    ],
    seoKeywords: [],
    thumbnailIdeas: [],
    confidence: 0.9,
  };
}

function blueprint(): CreativeBlueprint {
  return {
    schemaVersion: '1.0.0',
    scriptId: 'script-1',
    openingEmotion: 'curiosity',
    primaryEmotion: 'awe',
    secondaryEmotion: 'wonder',
    endingEmotion: 'wonder',
    narrativeArc: ['curiosity', 'escalation', 'reveal', 'resolution'],
    emotionTimeline: [
      { chapterId: 'chapter-1', primary: 'curiosity', secondary: 'wonder', energy: 0.6, intensity: 0.8, viewerExpectation: 'see the hunter', transitionEmotion: 'awe' },
      { chapterId: 'chapter-2', primary: 'awe', secondary: 'wonder', energy: 0.6, intensity: 0.8, viewerExpectation: 'feel the age', transitionEmotion: 'awe' },
      { chapterId: 'chapter-3', primary: 'awe', secondary: 'tension', energy: 0.8, intensity: 0.9, viewerExpectation: 'feel the power', transitionEmotion: 'tension' },
      { chapterId: 'chapter-4', primary: 'tension', secondary: 'surprise', energy: 0.9, intensity: 0.9, viewerExpectation: 'see the strike', transitionEmotion: 'wonder' },
      { chapterId: 'chapter-5', primary: 'wonder', secondary: 'curiosity', energy: 0.5, intensity: 0.7, viewerExpectation: 'understand the divide', transitionEmotion: 'reflection' },
      { chapterId: 'chapter-6', primary: 'wonder', secondary: 'satisfaction', energy: 0.5, intensity: 0.7, viewerExpectation: 'feel the wonder', transitionEmotion: 'satisfaction' },
    ],
    retentionTimeline: [
      { chapterId: 'chapter-1', risk: 'low', predictedDropOff: 0.1, reason: 'strong hook', recommendation: 'keep the hook first' },
      { chapterId: 'chapter-2', risk: 'low', predictedDropOff: 0.1, reason: 'ancient history', recommendation: 'keep the history beat' },
      { chapterId: 'chapter-3', risk: 'low', predictedDropOff: 0.1, reason: 'design reveal', recommendation: 'keep the design beat' },
      { chapterId: 'chapter-4', risk: 'low', predictedDropOff: 0.1, reason: 'action beat', recommendation: 'keep the strike' },
      { chapterId: 'chapter-5', risk: 'low', predictedDropOff: 0.1, reason: 'the contrast', recommendation: 'keep the divide' },
      { chapterId: 'chapter-6', risk: 'low', predictedDropOff: 0.1, reason: 'clear payoff', recommendation: 'resolve the question' },
    ],
    chapterEnergy: [
      { chapterId: 'chapter-1', mode: 'steady', energy: 0.6, sentenceLength: 'medium', density: 0.5 },
      { chapterId: 'chapter-2', mode: 'steady', energy: 0.6, sentenceLength: 'medium', density: 0.5 },
      { chapterId: 'chapter-3', mode: 'brisk', energy: 0.8, sentenceLength: 'short', density: 0.6 },
      { chapterId: 'chapter-4', mode: 'fast', energy: 0.9, sentenceLength: 'short', density: 0.7 },
      { chapterId: 'chapter-5', mode: 'steady', energy: 0.5, sentenceLength: 'medium', density: 0.4 },
      { chapterId: 'chapter-6', mode: 'slow', energy: 0.5, sentenceLength: 'medium', density: 0.4 },
    ],
    revealPlan: {
      questions: ['Why can humans not live like sharks?'],
      mysteries: [],
      delayedReveals: [],
      payoffs: ['the divide is the point'],
      conflict: [],
      resolution: 'the divide is the point',
    },
    transitionPlan: [
      { fromChapterId: 'chapter-1', toChapterId: 'chapter-2', style: 'crossfade' },
      { fromChapterId: 'chapter-2', toChapterId: 'chapter-3', style: 'crossfade' },
      { fromChapterId: 'chapter-3', toChapterId: 'chapter-4', style: 'crossfade' },
      { fromChapterId: 'chapter-4', toChapterId: 'chapter-5', style: 'cut' },
      { fromChapterId: 'chapter-5', toChapterId: 'chapter-6', style: 'cut' },
    ],
    musicDirection: 'mysterious',
    silencePlan: [],
    visualDensityTargets: [
      { chapterId: 'chapter-1', density: 0.5 },
      { chapterId: 'chapter-2', density: 0.5 },
      { chapterId: 'chapter-3', density: 0.7 },
      { chapterId: 'chapter-4', density: 0.7 },
      { chapterId: 'chapter-5', density: 0.5 },
      { chapterId: 'chapter-6', density: 0.5 },
    ],
    audienceJourney: ['curious', 'awe', 'tension', 'wonder'],
    creativeConfidence: 0.9,
  };
}

function sceneShot(id: string, index: number, seconds: number): SceneShot {
  const purposes: Array<SceneShot['narrativePurpose']> = ['establish', 'reveal', 'explain', 'climax', 'contrast', 'resolve'];
  const cameras: Array<SceneShot['cameraLanguage']> = ['extreme-wide', 'tracking', 'close-up', 'macro', 'drone', 'wide-shot'];
  const emotions = ['curiosity', 'awe', 'awe', 'tension', 'wonder', 'wonder'];
  const sound = ['low', 'low', 'medium', 'high', 'medium', 'low'] as const;
  const stages: Array<SceneShot['revealStage']> = ['setup', 'build', 'build', 'climax', 'payoff', 'resolution'];
  return {
    id,
    narrationRef: `chapter-${index + 1}`,
    startTimeSec: NARRATION.slice(0, index).reduce((sum, entry) => sum + entry.seconds, 0),
    endTimeSec: NARRATION.slice(0, index + 1).reduce((sum, entry) => sum + entry.seconds, 0),
    estimatedDurationSec: seconds,
    narrativePurpose: purposes[index] ?? 'advance',
    viewerObjective: index === 3 ? 'feel' : 'understand',
    emotion: emotions[index] ?? 'curiosity',
    energy: index === 3 ? 0.9 : index === 5 ? 0.4 : 0.6,
    revealStage: stages[index] ?? 'build',
    visualGoal: `shark ${index % 2 === 0 ? 'gliding' : 'hunting'} in deep water`,
    primarySubject: 'shark',
    secondarySubject: 'ocean',
    action: index === 3 ? 'strike' : 'swim',
    location: 'deep ocean',
    historicalPeriod: '',
    timeOfDay: 'unknown',
    // Visual modalities must alternate with the narration (contrast rule).
    // A real documentary never shows the same modality six times.
    requiredVisualType: (['stock-video', 'subject-close-up', 'scientific-diagram', 'macro-footage', 'comparison-visual', 'environmental-footage'] as const)[index] ?? 'stock-video',
    visualComplexity: index === 3 ? 0.8 : 0.5,
    expectedMotion: index === 3 ? 'fast tracking' : 'slow push in',
    cameraLanguage: cameras[index] ?? 'medium-shot',
    transitionStyle: 'hard-cut',
    soundPriority: sound[index] ?? 'low',
    musicIntensity: index === 3 ? 0.9 : 0.5,
    silenceOpportunity: index === 3,
    graphicOpportunity: index === 1 || index === 4,
    expectedVisualDensity: 0.5,
    sceneConfidence: 0.9,
  };
}

function scenePlan(scenes: SceneShot[]): ScenePlan {
  return {
    schemaVersion: '1.0.0',
    scriptId: 'script-1',
    scenes,
    storyboard: scenes.map((scene) => ({
      sceneId: scene.id, purpose: scene.narrativePurpose, visualDescription: scene.visualGoal,
      cameraDirection: scene.cameraLanguage, motionIntent: scene.expectedMotion,
      transition: scene.transitionStyle, timing: `${scene.estimatedDurationSec}s`,
      expectedAssets: [], graphicPlaceholders: [], audioNotes: scene.soundPriority,
    })),
    continuity: { violations: [], passed: true },
    timing: scenes.map((scene) => ({ sceneId: scene.id, durationSec: scene.estimatedDurationSec, attentionCurve: 'hold' as const })),
    totalDurationSec: scenes.reduce((sum, scene) => sum + scene.estimatedDurationSec, 0),
    sceneConfidence: 0.9,
  };
}

function visualScene(id: string, index: number): VisualPlan['scenes'][number] {
  const cameras = ['extreme-wide', 'tracking', 'close-up', 'macro', 'drone', 'wide-shot'];
  const styles: Array<'documentary' | 'cinematic' | 'educational'> = ['cinematic', 'documentary', 'cinematic', 'cinematic', 'educational', 'documentary'];
  const motions = ['steady push', 'tracking glide', 'slow push in', 'fast tracking, subject fills frame', 'top-down drift', 'settle'];
  return {
    sceneId: id,
    cameraIntent: cameras[index] ?? 'slow push in',
    visualStyle: styles[index] ?? 'cinematic',
    visualType: (['stock-video', 'subject-close-up', 'scientific-diagram', 'macro-footage', 'comparison-visual', 'environmental-footage'] as const)[index] ?? 'stock-video',
    motionNotes: motions[index] ?? 'steady',
    expectedDurationSec: NARRATION[index]?.seconds ?? 6,
    transition: 'hard-cut',
    graphicOpportunities: [],
    selectedAssets: [
      {
        asset: { provider: 'pexels', providerItemId: `golden-${id}`, kind: 'video' as const, url: `https://example.com/${id}.mp4`, license: 'free' as const, score: 9, tags: ['shark', 'ocean'], durationMs: 8000 },
        query: 'shark deep water',
        source: 'stock' as const,
        score: { overall: 9, narrationMatch: 9, semanticRelevance: 9, narrationAlignment: 9, storyImportance: 9, novelty: 9, temporalFit: 9, visualQuality: 9, authenticity: 9, motionQuality: 9, emotionalFit: 9, technicalQuality: 9, licenseConfidence: 9, providerConfidence: 9, generationCost: 10 },
        rationale: 'matches the beat',
      },
    ],
    alternativeAssets: [],
    fallbackAssets: [],
    licenseMetadata: [{ license: 'free' as const, commercialUse: true, attributionRequired: false, aiGenerationAllowed: true, verified: true }],
    generationDecisions: [],
    confidence: 0.95,
  };
}

function visualPlan(scenes: VisualPlan['scenes'][number][]): VisualPlan {
  return {
    schemaVersion: '1.0.0',
    scriptId: 'script-1',
    scenes,
    visualMemory: { assetUses: {}, maxUsesPerAsset: 1 },
    overallConfidence: 0.95,
  };
}

let work: string;

beforeAll(() => {
  work = join(tmpdir(), `cineflow-golden-${Date.now()}`);
  mkdirSync(work, { recursive: true });
});

afterAll(() => {
  try { rmSync(work, { recursive: true, force: true }); } catch { /* best effort */ }
});
/** Render one distinct moving clip: alternate test patterns + hue so the
 *  scene cut is unmistakable to scdet (a hue-only shift on the same moving
 *  pattern is a weak signal). */
function renderClip(id: string, index: number, seconds: number): string {
  const path = join(work, `${id}.mp4`);
  const pattern = index % 2 === 0 ? 'testsrc2' : 'testsrc';
  const hue = (index * 61) % 360;
  execFileSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', `${pattern}=s=320x180:d=${seconds}:r=24`, '-vf', `hue=h=${hue}`, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', path], { stdio: 'ignore' });
  return path;
}

function renderTone(path: string, freq: number, seconds: number): string {
  execFileSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', `sine=frequency=${freq}:duration=${seconds}`, '-c:a', 'pcm_s16le', '-ar', '48000', '-ac', '2', path], { stdio: 'ignore' });
  return path;
}

describe('golden production: full chain to a real, QA-passing MP4', () => {
  it('produces VIDEO_READY only through a real artifact validated end to end', async () => {
    // --- upstream plans (deterministic fixtures) ---
    const shots = NARRATION.map((entry, index) => sceneShot(entry.sceneId, index, entry.seconds));
    const visuals = NARRATION.map((entry, index) => visualScene(entry.sceneId, index));
    const researchReport = research();
    const scriptReport = script();
    const creativeBlueprint = blueprint();
    const scene = scenePlan(shots);
    const visual = visualPlan(visuals);

    // --- creative review (before the edit) ---
    const creative = evaluateCreative(scriptReport, {
      blueprint: creativeBlueprint,
      emotions: creativeBlueprint.emotionTimeline,
      pacing: creativeBlueprint.chapterEnergy,
      retention: creativeBlueprint.retentionTimeline,
    });
    expect(creative.scores.overall).toBeGreaterThanOrEqual(0.6);
    expect(creative.issues.filter((issue) => issue.severity === 'high')).toEqual([]);

    // --- timeline builder ---
    const timeline = buildTimelinePlan({ channel: CHANNEL, research: researchReport, script: scriptReport, creativeBlueprint, scenePlan: scene, visualPlan: visual, fps: 24 });
    if (!timeline.validation.passed) {
      // eslint-disable-next-line no-console
      console.log('TIMELINE ISSUES:', JSON.stringify(timeline.validation.issues, null, 1).slice(0, 3000));
      // eslint-disable-next-line no-console
      console.log('REGIONS:', JSON.stringify(timeline.regions.map((r) => ({ id: r.id, startMs: r.startMs, endMs: r.endMs }))));
      // eslint-disable-next-line no-console
      console.log('NARRATION:', JSON.stringify(timeline.synchronization.narration.map((n) => ({ id: n.sentenceId, startMs: n.startMs, endMs: n.endMs }))));
    }
    expect(timeline.validation.passed).toBe(true);

    // --- editorial director: beats.ts + boredom.ts + opening.ts + review ---
    const editPlan = buildEditPlan({ channel: CHANNEL, research: researchReport, script: scriptReport, creativeBlueprint, scenePlan: scene, visualPlan: visual, timelinePlan: timeline });
    if (!editPlan.review.passed) {
      // eslint-disable-next-line no-console
      console.log('EDITPLAN REVIEW ISSUES:', JSON.stringify(editPlan.review.issues, null, 1).slice(0, 6000));
      // eslint-disable-next-line no-console
      console.log('SCORES:', JSON.stringify(editPlan.review.scores));
      // eslint-disable-next-line no-console
      console.log('OVERALL:', editPlan.review.overall);
      // eslint-disable-next-line no-console
      console.log('BOREDOM:', JSON.stringify(editPlan.boredomMetrics));
      // eslint-disable-next-line no-console
      console.log('OPENING:', JSON.stringify(editPlan.openingAlignment));
    }
    expect(editPlan.review.passed).toBe(true);
    expect(editPlan.approvalStatus).toBe('approved');
    expect(editPlan.beats.length).toBeGreaterThanOrEqual(6);
    expect(editPlan.boredomMetrics.assetNovelty).toBeGreaterThanOrEqual(0.5);
    expect(editPlan.openingAlignment.checked).toBe(true);
    expect(editPlan.openingAlignment.passed).toBe(true);

    // --- render plan compiler ---
    const renderPlan = compileRenderPlan({ editPlan, timelinePlan: timeline, channel: CHANNEL });
    expect(renderPlan.videoTracks.length).toBeGreaterThanOrEqual(6);

    // --- real media: generate exactly what the compiled plan references ---
    const assets: Record<string, string> = {};
    renderPlan.videoTracks.forEach((track, index) => {
      if (track.assetRef) assets[track.assetRef] = renderClip(`clip-${index}`, index, (track.endMs - track.startMs) / 1000);
    });
    const audioAssets: Record<string, string> = {};
    for (const track of renderPlan.audioTracks) {
      if (!track.assetRef) continue;
      const seconds = (track.endMs - track.startMs) / 1000;
      if (track.kind === 'voiceover') audioAssets[track.assetRef] = renderTone(join(work, `${track.assetRef.replace(/:/g, '-')}.wav`), 240, seconds);
      else if (track.kind === 'music') audioAssets[track.assetRef] = renderTone(join(work, `${track.assetRef.replace(/:/g, '-')}.wav`), 110, seconds);
      else audioAssets[track.assetRef] = renderTone(join(work, `${track.assetRef.replace(/:/g, '-')}.wav`), 880, seconds);
    }

    // --- real render ---
    const outputPath = join(work, 'golden.mp4');
    const job = new RenderJob({});
    await executeRender({
      editPlan, timelinePlan: timeline, channel: CHANNEL,
      assets, audioAssets,
      config: { aspectRatio: '16:9', fps: 24, format: 'mp4', videoCodec: 'h264', audioCodec: 'aac', crf: 23, preset: 'veryfast', renderVersion: '12.0.0', providerVersion: '6.1.1' },
      provider: 'ffmpeg', workDir: join(work, 'render-work'), outputPath, job,
    });
    expect(existsSync(outputPath)).toBe(true);
    const sizeBytes = readFileSync(outputPath).length;
    expect(sizeBytes).toBeGreaterThan(10_000);

    // --- artifact validation: ffprobe + full decode on the real bytes ---
    const validation = validateArtifactBytes(new Uint8Array(readFileSync(outputPath)), {
      expectedDurationMs: renderPlan.project.durationMs,
      requireAudio: true,
      expectedVideoCodec: 'h264',
      expectedAudioCodec: 'aac',
    });
    expect(validation.valid).toBe(true);
    expect(validation.videoCodec).toBe('h264');
    expect(validation.audioCodec).toBe('aac');
    expect(validation.width).toBe(1920);
    expect(validation.height).toBe(1080);
    expect(validation.durationMs).toBeGreaterThan(25_000);

    // --- video QA on the ACTUAL artifact ---
    const qaPlan = renderPlan;
    const { report, critique } = await runVideoQa({
      videoPath: outputPath,
      renderPlan: qaPlan, timelinePlan: timeline, channel: CHANNEL, editPlan,
      // Detector sensitivity for the synthetic fixture: the default 0.3
      // scdet threshold misses two of the five hard cuts on upscaled test
      // patterns (the cuts are provably at 5/11/17/23/29s by frame hash).
      // All QUALITY thresholds (gate minimums, minOverallScore) stay at the
      // channel defaults; only the scene-change detector is sharpened.
      config: { sceneChangeThreshold: 0.15 },
      visualPlan: { scenes: visuals.map((entry) => ({ sceneId: entry.sceneId, selectedAssets: entry.selectedAssets.map((c) => ({ assetRef: `${c.asset.provider}:${c.asset.providerItemId}`, score: { narrationMatch: (c.score.narrationMatch ?? 9) / 10 } })) })) },
    });

    // --- final gate: VIDEO_READY only when every gate passes ---
    expect(report.decision).toBe('PASS');
    expect(report.technicalValidity).toBe('PASS');
    expect(report.viewerQuality).toBe('PASS');
    expect(report.gates.every((gate) => gate.passed)).toBe(true);
    expect(report.approval).toBe('AUTO_APPROVED');

    // --- the measured evidence the gate actually used ---
    expect(report.observability.framesAnalyzed).toBeGreaterThan(0);
    // No critical technical defect (black / frozen / decode).
    expect(report.issues.some((issue) => issue.severity === 'critical')).toBe(false);
    expect(report.issues.some((issue) => issue.description === 'Unexpected black section')).toBe(false);
    expect(report.issues.some((issue) => issue.description === 'Narration ends early')).toBe(false);
    expect(report.issues.some((issue) => issue.category === 'technical' && issue.severity === 'high')).toBe(false);
    // Editorial cuts measured, separated from technical frame changes.
    expect(report.sceneChangeStats.editorialBoundaries).toBeGreaterThanOrEqual(renderPlan.videoTracks.length - 1);
    // Reuse policy: every scene uses its own asset (the plan enforced it).
    const assetRefs = renderPlan.videoTracks.map((track) => track.assetRef);
    expect(new Set(assetRefs).size).toBe(assetRefs.length);
    // Alignment table carries a relevance score for every narration beat.
    for (const entry of report.alignment) {
      expect(entry.relevanceScore).not.toBeNull();
    }
    // The critique is evidence-backed (has timestamps and measured counts).
    expect(critique.viewerNote.length).toBeGreaterThan(10);
    expect(report.scores.creative).toBeGreaterThanOrEqual(5);
    expect(report.scores.overall).toBeGreaterThanOrEqual(6);
  }, 900000);
});
