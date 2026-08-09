// CineFlow QA runner: runs Phase 12 deterministic QA on the rendered video.
// Place in packages/video-qa/ so @cineflow/* resolves via its node_modules.
// Usage: node qa-run.mjs <videoPath> <qaInputJson>
import { readFileSync } from 'node:fs';
import { runVideoQa } from '@cineflow/video-qa';
import { channelConfigSchema, editPlanSchema, renderPlanSchema, timelinePlanSchema } from '@cineflow/shared';

const videoPath = process.argv[2];
const qa = JSON.parse(readFileSync(process.argv[3], 'utf8'));

const narr = qa.narration;
const totalMs = qa.durationMs;

function wrap(text, max = 42) {
  const words = text.split(' ');
  const lines = [];
  let cur = '';
  for (const w of words) {
    if (cur && (cur + ' ' + w).length > max) { lines.push(cur); cur = w; }
    else cur = cur ? cur + ' ' + w : w;
  }
  if (cur) lines.push(cur);
  return lines;
}

const channel = channelConfigSchema.parse({
  schemaVersion: '1.0.0', name: 'Why Humans Could Never Live Like Sharks', niche: 'science',
  brand: { name: 'Sharks', colors: ['#4FD1C5'], fonts: { heading: 'Montserrat', body: 'Inter' }, watermark: { enabled: false } },
  voice: { provider: 'google-tts', voice: 'en-US-ChristopherNeural' },
  tone: { style: 'documentary', pacing: 'measured', language: 'en' },
  pacing: { retentionEventEverySec: 15, maxStaticVisualSec: 6 },
  visual: { kenBurns: { enabled: true, intensity: 0.002 }, diversity: { minUniqueAssets: 20, maxUsesPerAsset: 4 } },
  music: { provider: 'pixabay-music', defaultMood: 'dark ambient', duckingDb: 6 },
  captions: { enabled: true, style: 'bottom-center', maxCharsPerLine: 42 },
  thumbnail: { palette: 'channel', textStyle: 'bold headline' },
  qualityGate: { passThreshold: 8, maxRevisions: 3 },
  platform: { targets: ['youtube'] },
});

const regions = qa.scenes.map((s) => ({
  id: `region-${s.id}`, kind: 'scene', startMs: s.startMs, endMs: s.endMs,
  sceneId: s.id, assetRefs: s.assetRefs, label: s.id,
}));

const timelinePlan = timelinePlanSchema.parse({
  schemaVersion: '1.0.0', planId: 'timeline-sharks-v1', scriptId: 'script-sharks-v1',
  sourceRefs: { scenePlan: '1.0.0', visualPlan: '1.0.0' },
  metadata: { fps: qa.fps, timecodeMode: 'non-drop-frame', vfrAware: false, timebase: 'milliseconds',
              resolution: { width: qa.width, height: qa.height }, aspectRatio: '16:9', durationMs: totalMs },
  tracks: [
    { id: 'video-1', kind: 'video', name: 'Video 1', index: 0 },
    { id: 'voiceover-1', kind: 'voiceover', name: 'Voiceover 1', index: 2 },
  ],
  layers: [{ id: 'video-base', name: 'Base', kind: 'video', trackId: 'video-1', startMs: 0, endMs: totalMs, priority: 0 }],
  regions,
  cuePoints: [],
  transitions: [],
  effects: [],
  captions: {
    enabled: true, style: 'bottom-center', maxCharsPerLine: 42,
    entries: qa.captions.map((c, i) => ({
      id: c.id, sentenceId: narr[i]?.sentenceId ?? c.id, sceneId: narr[i]?.sceneId,
      groupId: `g${i}`, startMs: c.startMs, endMs: c.endMs, text: c.text,
      lines: wrap(c.text),
    })),
  },
  graphics: { entries: [] },
  synchronization: {
    narration: narr.map((n, i) => ({
      sentenceId: n.sentenceId, chapterId: `chapter-${i + 1}`, sceneId: n.sceneId,
      text: n.text, startMs: n.startMs, endMs: n.endMs, wpm: 145,
    })),
    music: [{ id: 'm1', kind: 'music', startMs: 0, endMs: totalMs, label: 'bed' }],
    sfx: [], silence: [],
  },
  validation: { passed: true, issues: [] },
  confidence: {
    overall: 0.92,
    scores: { synchronization: 0.9, continuity: 0.9, timelineEfficiency: 0.9, captionTiming: 0.9,
              graphicTiming: 0.9, visualRhythm: 0.9, audioRhythm: 0.9, scenePacing: 0.9, completeness: 0.9 },
    revision: 0,
  },
});

const editPlan = editPlanSchema.parse({
  schemaVersion: '1.0.0', editPlanId: 'edit-sharks-v1', timelineId: 'timeline-sharks-v1', scriptId: 'script-sharks-v1', editVersion: 1,
  sourceRefs: { scenePlan: '1.0.0', visualPlan: '1.0.0', timelinePlan: '1.0.0' },
  decisions: [],
  rhythmMap: {
    metrics: { averageShotDurationMs: 9000, shotDurationVarianceMs: 4000, cutFrequencyPerMin: 7,
               sceneCount: qa.scenes.length, sceneDensityPerMin: 60 / (totalMs / 60000), narrationDensityWpm: 145,
               informationDensity: 0.5, visualChangeFrequencyPerMin: 12, emotionalIntensity: 0.6 },
    issues: [],
  },
  transitionMap: { entries: [] },
  motionMap: { entries: [] },
  attentionMap: { risks: [], predictedRetention: 0.85 },
  audioInteractionMap: { entries: [] },
  revisionHistory: { entries: [] },
  qualityScore: 0.9, confidence: 0.9, approvalStatus: 'approved',
  review: {
    schemaVersion: '1.0.0', editVersion: 1,
    scores: { narrationAlignment: 1, pacing: 1, rhythm: 1, visualDiversity: 1, continuity: 1,
              emotionalAlignment: 1, transitionQuality: 1, motionQuality: 1, attentionRisk: 1,
              effectDiscipline: 1, audioInteraction: 1, blueprintCompliance: 1, timelineIntegrity: 1 },
    overall: 0.92, issues: [], passed: true, revision: 0,
  },
});

const renderPlan = renderPlanSchema.parse({
  schemaVersion: '1.0.0', renderPlanId: 'rp-sharks-v1', editPlanId: 'edit-sharks-v1', timelineId: 'timeline-sharks-v1',
  project: { title: 'Why Humans Could Never Live Like Sharks', durationMs: totalMs,
             resolution: { width: qa.width, height: qa.height }, fps: qa.fps, aspectRatio: '16:9', timecodeMode: 'non-drop-frame' },
  output: { format: 'mp4', videoCodec: 'h264', audioCodec: 'aac', quality: { crf: 23, preset: 'veryfast' } },
  videoTracks: qa.scenes.map((s) => ({
    id: s.id, kind: 'video', assetRef: s.assetRefs[0] ?? s.id, sourcePath: videoPath,
    startMs: s.startMs, endMs: s.endMs, sourceInMs: 0, sourceOutMs: s.endMs - s.startMs,
  })),
  transitions: [],
  audioTracks: [{ id: 'at-1', kind: 'voiceover', assetRef: 'vo', startMs: 0, endMs: totalMs, volume: 1, fadeInMs: 0, fadeOutMs: 0 }],
  captions: {
    enabled: true,
    style: { position: 'bottom-center', fontFamily: 'Montserrat', fontSize: 12, fontWeight: 700,
             color: '#ffffff', highlightColor: '#4FD1C5', backgroundOpacity: 0.5, safeZone: 'tv' },
    entries: qa.captions.map((c) => ({ startMs: c.startMs, endMs: c.endMs, text: wrap(c.text).join('\n'), highlightWordIndex: 0 })),
  },
  graphics: [],
  fonts: [],
  hashes: { editPlanHash: 'a'.repeat(64), configHash: 'b'.repeat(64) },
  versions: { renderVersion: '11.0.0', provider: 'ffmpeg', providerVersion: '6.1.1' },
});

const { report, critique, technicalChecks } = await runVideoQa({
  videoPath,
  renderPlan,
  timelinePlan,
  channel,
  editPlan,
  config: {},  // platform defaults: minOverallScore 6, maxHighIssues 0, gate minima 5/6
});

console.log(JSON.stringify({ report, critique, technicalChecks }, null, 1));
