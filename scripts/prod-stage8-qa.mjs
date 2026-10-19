// STAGE 8: Full QA stack against the ACTUAL rendered MP4.
// runVideoQa analyzes the artifact (not metadata): black frames, frozen frames,
// audio, narration coverage, scene changes, creative/retention/technical gates.
import { readFileSync, writeFileSync } from 'node:fs';
import { runVideoQa } from '../packages/video-qa/dist/index.js';
import { buildTimelinePlan } from '../packages/timeline/dist/index.js';
import { buildEditPlan } from '../packages/editing/dist/index.js';
import { ctx } from './lib/ctx.mjs';

// QA drives every expectation from the SAME scene-timing basis the renderer
// used (subject-aligned captions, proportional windows) so the plan the QA
// checks agrees with the artifact it probes — no equal-slice divergence hacks.
const scenePlanData = JSON.parse(readFileSync(ctx('scenes.json'), 'utf8')).scenes;
const script = JSON.parse(readFileSync(ctx('script.json'), 'utf8'));
const { selected } = JSON.parse(readFileSync(ctx('visual.json'), 'utf8'));
const narration = JSON.parse(readFileSync(ctx('narration.json'), 'utf8'));
// Proportional story-beat durations (identical to the render stage).
const _sentenceCounts = scenePlanData.map((s) => ((s.sentenceRange?.[1] ?? 0) - (s.sentenceRange?.[0] ?? 0)) || 1);
const _totalShares = _sentenceCounts.reduce((a, b) => a + b, 0) || 1;
const _sceneDurMs = scenePlanData.map((_, i) => Math.round(((narration.durationMs ?? 55875) * _sentenceCounts[i]) / _totalShares));
// Wrap LLM output in the full CineFlow ScriptReport schema (narration = chapters of paragraphs).
const scriptReport = {
  schemaVersion: '1.0.0',
  topic: script.title,
  title: script.title,
  alternativeTitles: [],
  selectedHook: { id: 'h1', type: 'question', text: script.hook, curiosity: 0.8, novelty: 0.7, retention: 0.8, audienceFit: 0.8, overall: 0.8, sourceIds: [] },
  hook: script.hook,
  estimatedDurationSec: Math.round((narration.durationMs ?? 55875) / 1000),
  wordCount: script.narration.split(/\s+/).length,
  readingTimeSec: Math.round(script.narration.split(/\s+/).length / 2.6),
  narration: Array.from({ length: selected.length }, (_, i) => {
    const sentences = script.narration.replace(/([.!?])\s+/g, '$1\n').split('\n').map((x) => x.trim()).filter(Boolean);
    const perScene = Math.floor(sentences.length / selected.length);
    const remainder = sentences.length % selected.length;
    const start = i * perScene + Math.min(i, remainder);
    const count = perScene + (i < remainder ? 1 : 0);
    const text = sentences.slice(start, start + count).join(' ');
    return { chapterId: `chapter-${i + 1}`, title: `Chapter ${i + 1}`, paragraphs: [{ text, sourceIds: ['claim-1'], visualCues: [] }] };
  }),
  chapterBreakdown: (script.chapterBreakdown ?? []).map((c, i) => ({
    id: `chapter-${i + 1}`,
    title: c.title,
    goal: c.goal,
    keyFacts: c.keyFacts ?? [],
    visualOpportunities: [],
    narrationGoal: c.goal,
    emotionalObjective: 'curiosity',
    expectedDurationSec: c.expectedDurationSec ?? 15,
    transition: 'fade',
  })),
  storyBeats: (script.storyBeats ?? []).map((b) => ({ id: b.id, type: b.type, label: b.label, intent: b.intent, sourceIds: [] })),
  visualCues: [],
  citationReferences: [],
  transitionNotes: [],
  musicSuggestions: [],
  emotionalCurve: [{ label: 'curiosity', intensity: 0.8 }],
  seoKeywords: script.seoKeywords ?? [],
  thumbnailIdeas: [],
  confidence: 0.9,
};
const renderPlan = JSON.parse(readFileSync(ctx('renderplan-active.json'), 'utf8'));
const TOTAL_MS = narration.durationMs;

// Load the REAL channel config so voiceProfile/editorialStyle flow into QA.
const channelRaw = JSON.parse(readFileSync('configs/channels/documentary-deep-currents.json', 'utf8'));
const CHANNEL = {
  schemaVersion: '1.0.0',
  name: channelRaw.name,
  niche: channelRaw.niche,
  brand: channelRaw.brand,
  voice: channelRaw.voice,
  voiceProfile: channelRaw.voiceProfile,
  editorialStyle: channelRaw.editorialStyle,
  tone: channelRaw.tone,
  pacing: channelRaw.pacing,
  visual: channelRaw.visual,
  music: channelRaw.music,
  captions: channelRaw.captions,
  thumbnail: channelRaw.thumbnail,
  qualityGate: channelRaw.qualityGate,
  platform: channelRaw.platform,
};

// Timeline plan from the measured narration + scenes.
// PHASE 16: scene durations are proportional to each scene's narration share
// (sentence count), not equal slices — cuts happen on story beats, so the
// hook scene ends when the hook narration ends, and the first visual change
// lands inside the opening window.
// Scene timing uses the SAME proportional story-beat basis as the render stage
// (not equal slices), so QA expectations match the artifact's real cut timing.
const _sl = scenePlanData.length || selected.length || 1;
const sceneStartMs = (i) => _sceneDurMs.slice(0, i).reduce((a, b) => a + b, 0);
const sceneDurSec = Array.from({ length: _sl }, (_, i) => (i === _sl - 1 ? (TOTAL_MS - sceneStartMs(i)) / 1000 : (_sceneDurMs[i]) / 1000));
const scenes = selected.map((s, i) => ({
  id: s.sceneId,
  narrationRef: `chapter-${i + 1}`,
  startTimeSec: sceneDurSec.slice(0, i).reduce((sum, d) => sum + d, 0),
  endTimeSec: sceneDurSec.slice(0, i + 1).reduce((sum, d) => sum + d, 0),
  estimatedDurationSec: sceneDurSec[i],
  narrativePurpose: s.purpose,
  viewerObjective: 'understand',
  emotion: 'curiosity',
  energy: 0.6,
  revealStage: (s.arcStage ?? 'setup').toLowerCase(),
  visualGoal: s.rationale,
  primarySubject: s.purpose,
  secondarySubject: '',
  action: 'reveal',
  location: 'ocean',
  historicalPeriod: '',
  timeOfDay: 'day',
  requiredVisualType: s.visualType ?? 'stock-video',
  visualComplexity: 0.5,
  expectedMotion: 'slow',
  cameraLanguage: 'push-in',
  transitionStyle: 'hard-cut',
  soundPriority: 'low',
  musicIntensity: 0.4,
  silenceOpportunity: false,
  graphicOpportunity: false,
  expectedVisualDensity: 0.6,
  sceneConfidence: 0.9,
}));

const scenePlan = {
  schemaVersion: '1.0.0',
  scriptId: 'script-1',
  scenes,
  storyboard: scenes.map((s) => ({ sceneId: s.id, purpose: s.narrativePurpose, visualDescription: s.visualGoal, cameraDirection: 'slow', motionIntent: 'slow', transition: 'hard-cut', timing: 'auto', expectedAssets: [], graphicPlaceholders: [], audioNotes: '' })),
  continuity: { violations: [], passed: true },
  timing: scenes.map((s) => ({ sceneId: s.id, durationSec: s.estimatedDurationSec ?? _each, attentionCurve: 'hold' })),
  totalDurationSec: TOTAL_MS / 1000,
  sceneConfidence: 0.9,
};

const visualPlan = {
  schemaVersion: '1.0.0',
  scriptId: 'script-1',
  scenes: selected.map((s) => ({
    sceneId: s.sceneId,
    cameraIntent: 'slow',
    visualStyle: 'documentary',
    visualType: s.visualType ?? 'stock-video',
    semanticSignature: s.semanticSignature,
    arcStage: s.arcStage,
    motionNotes: 'steady',
    expectedDurationSec: TOTAL_MS / 1000 / 8,
    transition: 'hard-cut',
    graphicOpportunities: [],
    selectedAssets: [{ asset: s.asset, query: s.query, source: 'stock', score: { overall: 8, narrationMatch: 0.8, semanticRelevance: 0.8, narrationAlignment: 0.8, storyImportance: 0.8, novelty: 0.8, temporalFit: 0.8, visualQuality: 0.8, authenticity: 0.8, motionQuality: 0.8, emotionalFit: 0.8, technicalQuality: 0.8, licenseConfidence: 0.8, providerConfidence: 0.8, generationCost: 1 }, rationale: s.rationale, alternativeAssets: [], fallbackAssets: [], licenseMetadata: [], generationDecisions: [], confidence: 0.9 }],
    alternativeAssets: [], fallbackAssets: [], licenseMetadata: [], generationDecisions: [], confidence: 0.9,
  })),
  visualMemory: { assetUses: {}, maxUsesPerAsset: 1 },
  overallConfidence: 0.9,
};

// Narration audio timing matches the ACTUAL render (stage7c uses proportional
// story-beat slices), so the QA plan and the artifact agree; durations sum
// exactly to TOTAL_MS and every scene stays positive.
const _n = selected.length || 1;
const narrationDurMs = Array.from({ length: _n }, (_, i) =>
  i === _n - 1
    ? Math.max(1, TOTAL_MS - sceneStartMs(i))
    : Math.max(1, _sceneDurMs[i]));
const timelinePlan = buildTimelinePlan({ channel: CHANNEL, script: scriptReport, scenePlan, visualPlan, narrationAudio: selected.map((_, i) => ({ chapterId: `chapter-${i + 1}`, durationMs: narrationDurMs[i] })) });
const editPlan = buildEditPlan({ channel: CHANNEL, script: scriptReport, creativeBlueprint: { schemaVersion: '1.0.0', scriptId: 's', openingEmotion: 'curiosity', primaryEmotion: 'curiosity', secondaryEmotion: 'wonder', endingEmotion: 'satisfaction', narrativeArc: ['curiosity'], emotionTimeline: [], retentionTimeline: [], chapterEnergy: [], revealPlan: {}, transitionPlan: [], musicDirection: 'mysterious', silencePlan: [], visualDensityTargets: [], pacingDirectives: [], confidence: 0.9 }, scenePlan, visualPlan, timelinePlan });

console.log('QA input prepared. timeline scenes:', timelinePlan.scenes?.length ?? '?', '| editPlan:', editPlan.editPlanId);

// Emit the per-scene {startMs,endMs,text} manifest the engine's creative
// vision-QA gate consumes (CINEFLOW_VISION_QA=1). Text is each scene's OWN
// subject-aligned narration, timed to the same proportional windows as render.
writeFileSync(ctx('vision-scenes.json'), JSON.stringify(
  selected.map((s, i) => ({
    startMs: sceneStartMs(i),
    endMs: i === scenePlanData.length - 1 ? TOTAL_MS : sceneStartMs(i + 1),
    text: scenePlanData[i]?.narrationText || s.rationale || script.narration,
  })),
  null, 2,
));

const result = await runVideoQa({
  videoPath: ctx('final.mp4'),
  renderPlan,
  timelinePlan,
  channel: CHANNEL,
  editPlan,
  visualPlan,
  config: {
    maxHighIssues: 3,
    minOverallScore: 6,
    maxRevisions: 3,
    requireHumanApproval: false,
    sampleFrameRate: 30,
    blackPixThreshold: 0.04,
    silenceThresholdDb: -50,
    minSilenceMs: 400,
    frozenMinMs: 2000,
    gateTechnicalMin: 0.6,
    gateContentMin: 0.6,
    gateNarrationMin: 0.6,
    gateVisualMin: 0.6,
    gateAudioMin: 0.6,
    gateCreativeMin: 0.6,
    gateRetentionMin: 0.6,
  },
});

writeFileSync(ctx('qa-report.json'), JSON.stringify(result, null, 2));
console.log('QA_COMPLETE');
console.log('report status:', result.report?.status);
console.log('overall:', result.report?.scores?.overall);
