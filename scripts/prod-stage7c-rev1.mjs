// STAGE 7c: Rebuild render with QA-aligned captions + rerender, then rerun QA.
// The QA flagged: captions drifted from real narration timing. Fix: derive
// caption entries from the timeline builder's own sync map (single source of truth).
import { readFileSync, writeFileSync } from 'node:fs';
import { buildTimelinePlan } from '../packages/timeline/dist/index.js';
import { renderRenderPlan } from '../packages/renderer/dist/index.js';

// Reuse the QA driver's prepared inputs by importing the same construction.
// Simplest robust approach: run the QA prep inline (it already validates).
const script = JSON.parse(readFileSync('/tmp/cineflow-script.json', 'utf8'));
const narration = JSON.parse(readFileSync('/tmp/cineflow-narration.json', 'utf8'));
const { selected } = JSON.parse(readFileSync('/tmp/cineflow-visual.json', 'utf8'));
const TOTAL_MS = narration.durationMs;

// ---- Build timeline plan (same as QA driver) to get the ALIGNED captions ----
const sceneDurSec = TOTAL_MS / 1000 / selected.length;
const scenes = selected.map((s, i) => ({
  id: s.sceneId, narrationRef: `chapter-${i + 1}`, startTimeSec: i * sceneDurSec, endTimeSec: (i + 1) * sceneDurSec,
  estimatedDurationSec: sceneDurSec, narrativePurpose: s.purpose, viewerObjective: 'understand', emotion: 'curiosity',
  energy: 0.6, revealStage: 'setup', visualGoal: s.rationale, primarySubject: s.purpose, secondarySubject: '',
  action: 'reveal', location: 'ocean', historicalPeriod: '', timeOfDay: 'day', requiredVisualType: 'stock-video',
  visualComplexity: 0.5, expectedMotion: 'slow', cameraLanguage: 'push-in', transitionStyle: 'hard-cut',
  soundPriority: 'low', musicIntensity: 0.4, silenceOpportunity: false, graphicOpportunity: false,
  expectedVisualDensity: 0.6, sceneConfidence: 0.9,
}));
const scenePlan = { schemaVersion: '1.0.0', scriptId: 'script-1', scenes,
  storyboard: scenes.map((s) => ({ sceneId: s.id, purpose: s.narrativePurpose, visualDescription: s.visualGoal, cameraDirection: 'slow', motionIntent: 'slow', transition: 'hard-cut', timing: 'auto', expectedAssets: [], graphicPlaceholders: [], audioNotes: '' })),
  continuity: { violations: [], passed: true }, timing: scenes.map((s) => ({ sceneId: s.id, durationSec: sceneDurSec, attentionCurve: 'hold' })), totalDurationSec: TOTAL_MS / 1000, sceneConfidence: 0.9 };
const visualPlan = { schemaVersion: '1.0.0', scriptId: 'script-1',
  scenes: selected.map((s) => ({ sceneId: s.sceneId, cameraIntent: 'slow', visualStyle: 'documentary', motionNotes: 'steady', expectedDurationSec: sceneDurSec, transition: 'hard-cut', graphicOpportunities: [], selectedAssets: [{ asset: s.asset, query: s.query, source: 'stock', score: { narrationMatch: 0.8 }, rationale: s.rationale, alternativeAssets: [], fallbackAssets: [], licenseMetadata: [], generationDecisions: [], confidence: 0.9 }], alternativeAssets: [], fallbackAssets: [], licenseMetadata: [], generationDecisions: [], confidence: 0.9 })),
  visualMemory: { assetUses: {}, maxUsesPerAsset: 1 }, overallConfidence: 0.9 };
const scriptReport = { schemaVersion: '1.0.0', topic: script.title, title: script.title, alternativeTitles: [],
  selectedHook: { id: 'h1', type: 'question', text: script.hook, curiosity: 0.8, novelty: 0.7, retention: 0.8, audienceFit: 0.8, overall: 0.8, sourceIds: [] }, hook: script.hook,
  estimatedDurationSec: Math.round(TOTAL_MS / 1000), wordCount: script.narration.split(/\s+/).length,
  readingTimeSec: Math.round(script.narration.split(/\s+/).length / 2.6),
  narration: Array.from({ length: selected.length }, (_, i) => {
    const sentences = script.narration.replace(/([.!?])\s+/g, '$1\n').split('\n').map((x) => x.trim()).filter(Boolean);
    // proportional distribution: each scene gets floor(total/n) or +1 for the remainder
    const perScene = Math.floor(sentences.length / selected.length);
    const remainder = sentences.length % selected.length;
    const start = i * perScene + Math.min(i, remainder);
    const count = perScene + (i < remainder ? 1 : 0);
    const text = sentences.slice(start, start + count).join(' ');
    return { chapterId: `chapter-${i + 1}`, title: `Chapter ${i + 1}`, paragraphs: [{ text, sourceIds: ['claim-1'], visualCues: [] }] };
  }),
  chapterBreakdown: (script.chapterBreakdown ?? []).map((c, i) => ({ id: `chapter-${i + 1}`, title: c.title, goal: c.goal, keyFacts: c.keyFacts ?? [], visualOpportunities: [], narrationGoal: c.goal, emotionalObjective: 'curiosity', expectedDurationSec: c.expectedDurationSec ?? 15, transition: 'fade' })),
  storyBeats: (script.storyBeats ?? []).map((b) => ({ id: b.id, type: b.type, label: b.label, intent: b.intent, sourceIds: [] })),
  visualCues: [], citationReferences: [], transitionNotes: [], musicSuggestions: [], emotionalCurve: [{ label: 'curiosity', intensity: 0.8 }], seoKeywords: script.seoKeywords ?? [], thumbnailIdeas: [], confidence: 0.9 };
const CHANNEL = { schemaVersion: '1.0.0', name: 'prod-test', niche: 'science documentary',
  brand: { name: 'Test', colors: ['#0a3d62'], fonts: { heading: 'Inter', body: 'Inter' }, watermark: { enabled: false, position: 'bottom-right' } },
  voice: { provider: 'voicebox', voice: 'epik-narrator', speed: 1, pitch: 0 }, tone: { style: 'documentary', pacing: 'measured', language: 'en' },
  pacing: { retentionEventEverySec: 15, maxStaticVisualSec: 8 }, visual: { kenBurns: { enabled: true, intensity: 0.002 }, diversity: { minUniqueAssets: 8, maxUsesPerAsset: 1 } },
  music: { provider: 'pixabay-music', defaultMood: 'mysterious', duckingDb: 6 }, captions: { enabled: true, style: 'bottom-center', maxCharsPerLine: 42 },
  thumbnail: { palette: 'channel', textStyle: 'bold headline' }, qualityGate: { passThreshold: 8, maxRevisions: 3 }, platform: { targets: ['youtube'] } };

const timeline = buildTimelinePlan({ channel: CHANNEL, script: scriptReport, scenePlan, visualPlan, narrationAudio: Array.from({ length: selected.length }, (_, i) => ({ chapterId: `chapter-${i + 1}`, durationMs: TOTAL_MS / selected.length })) });
console.log('timeline captions:', timeline.captions?.entries?.length);
// CRITICAL: caption entries must come from the SYNCHRONIZATION map (same source the
// QA's caption-qa checks against), not the caption plan's own offsets.
const syncNarration = timeline.synchronization?.narration ?? [];
console.log('sync narration entries:', syncNarration.length, '| first:', JSON.stringify(syncNarration[0] ?? null));
// The renderer emits its first frame at 0; the timeline includes a pre-roll lead-in.
// QA rebases narration to render time (offset = first timeline start - first track start),
// so caption entries must be rebased identically or caption-qa flags every offset.
const firstTimelineStartMs = syncNarration.length > 0 ? Math.min(...syncNarration.map((e) => e.startMs)) : 0;
const firstRenderStartMs = 0; // renderer emits first frame at 0
const rebaseOffsetMs = Math.max(0, firstTimelineStartMs - firstRenderStartMs);
console.log('rebase offset:', rebaseOffsetMs, 'ms');
const MAX_CAPTION_CHARS = 42;
function wrapCaption(text) {
  const words = text.split(' ');
  const lines = [];
  let line = '';
  for (const w of words) {
    if ((line + ' ' + w).trim().length > MAX_CAPTION_CHARS) { if (line) lines.push(line); line = w; }
    else line = (line + ' ' + w).trim();
  }
  if (line) lines.push(line);
  return lines.join('\n');
}
const tlCaptions = syncNarration.map((c) => ({
  startMs: Math.max(0, c.startMs - rebaseOffsetMs),
  endMs: Math.max(0, c.endMs - rebaseOffsetMs),
  text: wrapCaption(c.text),
  animation: 'none',
}));
console.log('first 3:', JSON.stringify(tlCaptions.slice(0, 3), null, 1));

// ---- Rebuild render plan with aligned captions ----
const assetsManifest = JSON.parse(readFileSync('/tmp/cineflow-assets-norm.json', 'utf8'));
// PHASE 16: story-beat scene durations (proportional to narration share),
// matching the stage-7 render so plan and artifact agree.
const scenePlanData = JSON.parse(readFileSync('/tmp/cineflow-scenes.json', 'utf8')).scenes;
const sentenceCounts = scenePlanData.map((s) => ((s.sentenceRange?.[1] ?? 0) - (s.sentenceRange?.[0] ?? 0)) || 1);
const totalShares = sentenceCounts.reduce((sum, v) => sum + v, 0);
const sceneDurMs = scenePlanData.map((_, i) => Math.round((TOTAL_MS * sentenceCounts[i]) / totalShares));
const n = selected.length;
const sceneStart = (i) => sceneDurMs.slice(0, i).reduce((sum, d) => sum + d, 0);
const MOTION = { hook: [{ kind: 'push-in', startMs: 0, endMs: sceneDurMs[0], strength: 0.04 }], ancient: [{ kind: 'drift', startMs: 0, endMs: sceneDurMs[1], x: -0.02, y: 0 }], skeleton: [{ kind: 'pan', startMs: 0, endMs: sceneDurMs[2], x: 0.03 }], buoyancy: [{ kind: 'tilt', startMs: 0, endMs: sceneDurMs[3], y: 0.03 }], respiration: [{ kind: 'push-in', startMs: 0, endMs: sceneDurMs[4], strength: 0.06 }], chemistry: [{ kind: 'zoom-slow', startMs: 0, endMs: sceneDurMs[5], strength: 0.03 }], senses: [{ kind: 'drift', startMs: 0, endMs: sceneDurMs[6], x: 0.02, y: -0.01 }], payoff: [{ kind: 'pull-back', startMs: 0, endMs: sceneDurMs[7], strength: 0.05 }] };
const videoTracks = selected.map((s, i) => ({ id: `vt-${i + 1}`, kind: 'video', assetRef: `a${i + 1}`, startMs: sceneStart(i), endMs: i === n - 1 ? TOTAL_MS : sceneStart(i + 1), sourceInMs: 0, sourceOutMs: sceneDurMs[i], transform: { scale: 1, x: 0, y: 0, rotation: 0, opacity: 1, blendMode: 'normal' }, motion: MOTION[s.purpose] ?? [], freezeFrameMs: undefined, speed: 1 }));
const transitions = []; for (let i = 1; i < n; i++) transitions.push({ id: `tr-${i}`, atMs: sceneStart(i), type: 'hard-cut', durationMs: 0, fromTrackId: `vt-${i}`, toTrackId: `vt-${i + 1}` });

const plan = { schemaVersion: '1.0.0', renderPlanId: 'cineflow-prod-shark-002', editPlanId: 'edit-shark-002-v1', timelineId: 'timeline-shark-002',
  project: { title: script.title, durationMs: TOTAL_MS, resolution: { width: 1920, height: 1080 }, fps: 30, aspectRatio: '16:9' },
  output: { format: 'mp4', videoCodec: 'h264', audioCodec: 'aac' }, videoTracks, transitions,
  audioTracks: [{ id: 'at-vo', kind: 'voiceover', assetRef: 'vo', startMs: 0, endMs: TOTAL_MS, volume: 1, fadeInMs: 200, fadeOutMs: 300 }],
  captions: { enabled: true, entries: tlCaptions }, graphics: [],
  fonts: [{ family: 'Inter', weights: [400, 600], license: 'open', fallback: 'sans-serif' }],
  hashes: { editPlanHash: 'shark-002', configHash: 'prod-test', renderPlanHash: 'shark-002-render-v1' },
  versions: { renderVersion: '11.0.0', provider: 'ffmpeg', providerVersion: '6.1.1' } };
writeFileSync('/tmp/cineflow-renderplan-v2.json', JSON.stringify(plan, null, 2));

const assets = {}; selected.forEach((s, i) => { assets[`a${i + 1}`] = assetsManifest[s.sceneId]; });
const audioAssets = { vo: '/tmp/cineflow-narration.wav' };
console.log('RENDERING v2 with', tlCaptions.length, 'aligned captions...');
const manifest = await renderRenderPlan({ plan, assets, audioAssets, provider: 'ffmpeg', workDir: '/tmp/cineflow-render-work-v2', outputPath: '/tmp/cineflow-shark-v2.mp4' });
console.log('V2_RENDER:', JSON.stringify({ durationMs: manifest.artifact.durationMs, size: manifest.artifact.sizeBytes, validation: manifest.validation.passed }));

// Remix audio (music + sfx) onto v2.
import { execFileSync } from 'node:child_process';
import { existsSync as _es } from 'node:fs';
let _MUSIC = process.env.CINEFLOW_MUSIC_BED;
if (!_MUSIC || !_es(_MUSIC)) { const f = '/home/ubuntu/cineflow/assets/music/real-bed.wav'; _MUSIC = _es(f) ? f : _MUSIC; }
if (!_MUSIC || !_es(_MUSIC)) throw new Error('CINEFLOW_MUSIC_BED not found');
const TOTAL_SEC = TOTAL_MS / 1000;
execFileSync('ffmpeg', ['-y', '-v', 'error', '-stream_loop', '2', '-i', _MUSIC, '-t', String(TOTAL_SEC), '-af', 'volume=0.35,afade=t=in:d=2,afade=t=out:st=' + String(TOTAL_SEC - 3) + ':d=3', '-ar', '48000', '-ac', '2', '/tmp/cineflow-music-bed.wav'], { timeout: 180000 });
execFileSync('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'anoisesrc=color=pink:amplitude=0.06:duration=' + String(TOTAL_SEC), '-af', 'lowpass=f=400,highpass=f=80,volume=0.5', '-ar', '48000', '-ac', '2', '/tmp/cineflow-sfx-ambience.wav'], { timeout: 120000 });
execFileSync('ffmpeg', ['-y', '-v', 'error', '-i', '/tmp/cineflow-narration.wav', '-i', '/tmp/cineflow-music-bed.wav', '-i', '/tmp/cineflow-sfx-ambience.wav', '-filter_complex', '[1:a]volume=0.28[m];[2:a]volume=0.5[a];[0:a][m][a]amix=inputs=3:duration=longest:normalize=0[out]', '-map', '[out]', '-ar', '48000', '-ac', '2', '/tmp/cineflow-audio-mix.wav'], { timeout: 180000 });
execFileSync('ffmpeg', ['-y', '-v', 'error', '-i', '/tmp/cineflow-shark-v2.mp4', '-i', '/tmp/cineflow-audio-mix.wav', '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', '/tmp/cineflow-shark-v2-mixed.mp4'], { timeout: 180000 });
console.log('V2_MIXED_OK');
writeFileSync('/tmp/cineflow-renderplan-active.json', JSON.stringify(plan, null, 2));
