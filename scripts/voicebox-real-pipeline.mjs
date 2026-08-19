/**
 * REAL Voicebox → CineFlow pipeline test. Uses the actual built
 * VoiceboxProvider against the live local service (127.0.0.1:8000), then
 * feeds the measured narration duration into the real timeline builder and
 * edit director. Run: node scripts/voicebox-real-pipeline.mjs
 */
import { VoiceboxProvider } from '../packages/providers/dist/index.js';
import { buildTimelinePlan } from '../packages/timeline/dist/index.js';
import { buildEditPlan } from '../packages/editing/dist/index.js';

const NARRATION = [
  'Deep beneath the surface, entire ecosystems thrive in total darkness. ',
  'Creatures here generate their own light, painting the abyss in flashes of blue and green. ',
  'Some fish carry lanterns on their heads, while others drift like living constellations. ',
  'This hidden world reminds us that discovery never ends, and that every expedition into the deep reveals something new.',
].join('');

const CHANNEL = {
  schemaVersion: '1.0.0',
  name: 'deep-ocean',
  niche: 'ocean mysteries',
  brand: { name: 'Deep Ocean', colors: ['#0a3d62'], fonts: { heading: 'Merriweather', body: 'Inter' }, watermark: { enabled: true, position: 'bottom-right' } },
  voice: { provider: 'voicebox', voice: 'cineflow-narrator', speed: 1, pitch: 0 },
  tone: { style: 'documentary', pacing: 'measured', language: 'en' },
  pacing: { retentionEventEverySec: 15, maxStaticVisualSec: 8 },
  visual: { kenBurns: { enabled: true, intensity: 0.002 }, diversity: { minUniqueAssets: 20, maxUsesPerAsset: 3 } },
  music: { provider: 'pixabay-music', defaultMood: 'mysterious', duckingDb: 6 },
  captions: { enabled: true, style: 'bottom-center', maxCharsPerLine: 42 },
  thumbnail: { palette: 'channel', textStyle: 'bold headline' },
  qualityGate: { passThreshold: 8, maxRevisions: 3 },
  platform: { targets: ['youtube'] },
};

const SCRIPT = {
  schemaVersion: '1.0.0',
  topic: 'ocean',
  title: 'Deep Ocean',
  alternativeTitles: [],
  selectedHook: { id: 'h1', type: 'question', text: 'q', curiosity: 0.8, novelty: 0.7, retention: 0.8, audienceFit: 0.8, overall: 0.8, sourceIds: [] },
  hook: 'q',
  estimatedDurationSec: 30,
  wordCount: 45,
  readingTimeSec: 16,
  narration: [
    { chapterId: 'chapter-1', title: 'The Deep', paragraphs: [{ text: NARRATION, sourceIds: [], visualCues: [] }] },
  ],
  chapterBreakdown: [
    { id: 'chapter-1', title: 'The Deep', goal: 'g', keyFacts: [], visualOpportunities: [], narrationGoal: 'n', emotionalObjective: 'e', expectedDurationSec: 25, transition: 'fade' },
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

const SCENE = {
  id: 'sc1',
  narrationRef: 'chapter-1',
  startTimeSec: 0,
  endTimeSec: 30,
  estimatedDurationSec: 30,
  narrativePurpose: 'establish',
  viewerObjective: 'understand',
  emotion: 'curiosity',
  energy: 0.6,
  revealStage: 'setup',
  visualGoal: 'show the deep',
  primarySubject: 'deep sea',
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

const SCENE_PLAN = {
  schemaVersion: '1.0.0',
  scriptId: 'script-1',
  scenes: [SCENE],
  storyboard: [{ sceneId: 'sc1', purpose: 'establish', visualDescription: 'x', cameraDirection: 'y', motionIntent: 'z', transition: 'hard-cut', timing: '25s', expectedAssets: [], graphicPlaceholders: [], audioNotes: 'a' }],
  continuity: { violations: [], passed: true },
  timing: [{ sceneId: 'sc1', durationSec: 30, attentionCurve: 'hold' }],
  totalDurationSec: 30,
  sceneConfidence: 0.9,
};

const VISUAL = {
  schemaVersion: '1.0.0',
  scriptId: 'script-1',
  scenes: [{
    sceneId: 'sc1',
    cameraIntent: 'slow push in',
    visualStyle: 'documentary',
    motionNotes: 'steady',
    expectedDurationSec: 30,
    transition: 'hard-cut',
    graphicOpportunities: [],
    selectedAssets: [{
      asset: { provider: 'pexels', providerItemId: 'a-sc1', kind: 'video', url: 'https://example.com/sc1.mp4', license: 'free', score: 8, tags: [], durationMs: 30000 },
      query: 'ocean', source: 'stock',
      score: { overall: 8, narrationMatch: 8, semanticRelevance: 8, narrationAlignment: 8, storyImportance: 8, novelty: 8, temporalFit: 8, visualQuality: 8, authenticity: 8, motionQuality: 8, emotionalFit: 8, technicalQuality: 8, licenseConfidence: 8, providerConfidence: 8, generationCost: 10 },
      rationale: 'fits', alternativeAssets: [], fallbackAssets: [], licenseMetadata: [], generationDecisions: [], confidence: 0.9,
    }],
    alternativeAssets: [],
    fallbackAssets: [],
    licenseMetadata: [{ license: 'free', commercialUse: true, attributionRequired: false, aiGenerationAllowed: true, verified: true }],
    generationDecisions: [],
    confidence: 0.9,
  }],
  visualMemory: { assetUses: {}, maxUsesPerAsset: 3 },
  overallConfidence: 0.9,
};

const BLUEPRINT = {
  schemaVersion: '1.0.0',
  scriptId: 'script-1',
  openingEmotion: 'curiosity',
  primaryEmotion: 'curiosity',
  secondaryEmotion: 'wonder',
  endingEmotion: 'satisfaction',
  narrativeArc: ['curiosity'],
  emotionTimeline: [{ chapterId: 'chapter-1', primary: 'curiosity', secondary: 'wonder', energy: 0.6, intensity: 0.8, viewerExpectation: 'see the deep', transitionEmotion: 'wonder' }],
  retentionTimeline: [],
  chapterEnergy: [{ chapterId: 'chapter-1', mode: 'steady', energy: 0.5, sentenceLength: 'medium', density: 0.5 }],
  revealPlan: { questions: [], mysteries: [], delayedReveals: [], payoffs: [], conflict: [], resolution: 'satisfied' },
  transitionPlan: [],
  musicDirection: 'mysterious',
  silencePlan: [],
  visualDensityTargets: [{ chapterId: 'chapter-1', density: 0.5 }],
  pacingDirectives: [],
  confidence: 0.9,
};

async function main() {
  // 1. REAL TTS: the built provider against the live local Voicebox.
  const provider = new VoiceboxProvider({ baseUrl: 'http://127.0.0.1:8000', defaultProfile: 'cineflow-narrator' }, { timeoutMs: 600000, maxAttempts: 1 });
  const audio = await provider.synthesize({ text: NARRATION, tenantId: 'tenant-a' });
  console.log('REAL TTS ok:', JSON.stringify({
    durationMs: audio.durationMs,
    engine: audio.engine,
    model: audio.model,
    voiceId: audio.voiceId,
    bytes: audio.audio.length,
    artifactId: audio.artifactId.slice(0, 12) + '...',
  }));

  // 2. REAL timeline: measured duration is the timing authority.
  const timeline = buildTimelinePlan({
    channel: CHANNEL,
    script: SCRIPT,
    scenePlan: SCENE_PLAN,
    visualPlan: VISUAL,
    narrationAudio: [{ chapterId: 'chapter-1', durationMs: audio.durationMs }],
  });
  const sync = timeline.synchronization.narration;
  const totalSpanMs = sync.reduce((sum, entry) => sum + (entry.endMs - entry.startMs), 0);
  console.log('Timeline sync ok:', JSON.stringify({
    measuredDurationMs: audio.durationMs,
    narrationSpanMs: totalSpanMs,
    sentences: sync.length,
    wpm: sync.map((entry) => entry.wpm),
  }));
  if (Math.abs(totalSpanMs - audio.durationMs) > 1000) {
    throw new Error(`editor did not use the measured narration duration: span ${totalSpanMs}ms vs audio ${audio.durationMs}ms`);
  }

  // 3. REAL edit plan on top of the measured-timing timeline.
  const editPlan = buildEditPlan({ channel: CHANNEL, script: SCRIPT, creativeBlueprint: BLUEPRINT, scenePlan: SCENE_PLAN, visualPlan: VISUAL, timelinePlan: timeline });
  console.log('EditPlan ok:', JSON.stringify({
    editPlanId: editPlan.editPlanId,
    approvalStatus: editPlan.approvalStatus,
    qualityScore: editPlan.qualityScore,
    decisions: editPlan.decisions.length,
    beats: editPlan.beats.length,
  }));
  console.log('REAL_PIPELINE_OK');
}

main().catch((error) => {
  console.error('REAL_PIPELINE_FAILED:', error.message ?? error);
  process.exit(1);
});
