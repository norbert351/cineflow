// STAGE 7c (REV 1): Build the FINAL authoritative render.
// Assertions fixed vs the original:
//  * path scoping through ctx() so parallel productions never collide;
//  * generic per-scene motion derived from the scene's OWN arc stage + visual
//    type (no hardcoded shark-purpose map, no fixed 8-scene assumption);
//  * captions are subject-aligned: each scene shows the narration text the
//    scene planner assigned to THAT scene, timed to that scene's window — so
//    words and visuals agree (the accuracy fix the vision-QA gap exposed);
//  * writes ONE canonical artifact: <workdir>/final.mp4, which the engine
//    probes as the production's proof of delivery.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { renderRenderPlan } from '../packages/renderer/dist/index.js';
import { ctx, WORK_DIR } from './lib/ctx.mjs';

const script = JSON.parse(readFileSync(ctx('script.json'), 'utf8'));
const narration = JSON.parse(readFileSync(ctx('narration.json'), 'utf8'));
const { selected } = JSON.parse(readFileSync(ctx('visual.json'), 'utf8'));
const scenePlanData = JSON.parse(readFileSync(ctx('scenes.json'), 'utf8')).scenes;
const assetsManifest = JSON.parse(readFileSync(ctx('assets-norm.json'), 'utf8'));

const TOTAL_MS = narration.durationMs; // measured narration = timing authority
const FPS = 30, W = 1920, H = 1080;
const n = scenePlanData.length || selected.length || 1;

// Story-beat scene durations: proportional to each scene's narration share
// (sentenceCounts), so cuts land on narration beats and the window of a scene
// holds that scene's narration — the timing basis for subject-aligned captions.
const sentenceCounts = scenePlanData.map((s) => ((s.sentenceRange?.[1] ?? 0) - (s.sentenceRange?.[0] ?? 0)) || 1);
const totalShares = sentenceCounts.reduce((sum, v) => sum + v, 0);
const sceneDurMs = scenePlanData.map((_, i) => Math.round((TOTAL_MS * sentenceCounts[i]) / totalShares));
const sceneStart = (i) => sceneDurMs.slice(0, i).reduce((sum, d) => sum + d, 0);

// Generic motion from each scene's own arc stage + visual type — never a fixed
// topic/purpose map (works for any niche, any scene count).
function motionForScene(scene, i, durMs) {
  const arc = String(scene.arcStage ?? scene.purpose ?? '').toLowerCase();
  const vt = String(scene.visualType ?? '').toLowerCase();
  if (arc.startsWith('open') || arc.startsWith('hook')) return [{ kind: 'push-in', startMs: 0, endMs: durMs, strength: 0.04 }];
  if (arc.includes('payoff') || arc === 'climax') return [{ kind: 'pull-out', startMs: 0, endMs: durMs, strength: 0.05 }];
  if (vt.includes('diagram') || vt.includes('infographic') || vt.includes('chart')) return [{ kind: 'pan', startMs: 0, endMs: durMs, x: 0.02 }];
  if (i % 3 === 1) return [{ kind: 'drift', startMs: 0, endMs: durMs, x: -0.02, y: 0 }];
  if (i % 3 === 2) return [{ kind: 'tilt', startMs: 0, endMs: durMs, y: 0.02 }];
  return [{ kind: 'zoom', startMs: 0, endMs: durMs, from: { scale: 1 }, to: { scale: 1.05 }, easing: 'ease-in-out' }];
}

const videoTracks = selected.map((s, i) => ({
  id: `vt-${i + 1}`, kind: 'video', assetRef: `a${i + 1}`,
  startMs: sceneStart(i), endMs: i === n - 1 ? TOTAL_MS : sceneStart(i + 1),
  sourceInMs: 0, sourceOutMs: sceneDurMs[i],
  transform: { scale: 1, x: 0, y: 0, rotation: 0, opacity: 1, blendMode: 'normal' },
  motion: motionForScene(scenePlanData[i] ?? s, i, sceneDurMs[i]),
  speed: 1,
}));

const transitions = [];
for (let i = 1; i < n; i++) transitions.push({ id: `tr-${i}`, atMs: sceneStart(i), type: 'hard-cut', durationMs: 0, fromTrackId: `vt-${i}`, toTrackId: `vt-${i + 1}` });

// Subject-aligned captions: each scene carries the narration text written for
// IT, timed to its own window. No global even split, no cross-scene drift.
const MAX_CAPTION_CHARS = 42;
function wrapCaption(text) {
  const words = String(text).split(' ');
  const lines = [];
  let line = '';
  for (const w of words) {
    if ((line + ' ' + w).trim().length > MAX_CAPTION_CHARS) { if (line) lines.push(line); line = w; }
    else line = (line + ' ' + w).trim();
  }
  if (line) lines.push(line);
  return lines.join('\n');
}
const tlCaptions = scenePlanData.map((sc, i) => ({
  startMs: sceneStart(i),
  endMs: i === scenePlanData.length - 1 ? TOTAL_MS : sceneStart(i + 1),
  text: wrapCaption(sc.narrationText || sc.visualGoal || script.narration),
  animation: 'none',
}));

const plan = {
  schemaVersion: '1.0.0', renderPlanId: `cineflow-prod-${Date.now()}`, editPlanId: 'edit-final-v1', timelineId: 'timeline-final-v1',
  project: { title: script.title, durationMs: TOTAL_MS, resolution: { width: W, height: H }, fps: FPS, aspectRatio: '16:9' },
  output: { format: 'mp4', videoCodec: 'h264', audioCodec: 'aac' }, videoTracks, transitions,
  audioTracks: [{ id: 'at-vo', kind: 'voiceover', assetRef: 'vo', startMs: 0, endMs: TOTAL_MS, volume: 1, fadeInMs: 200, fadeOutMs: 300 }],
  captions: { enabled: true, entries: tlCaptions }, graphics: [], fonts: [{ family: 'Inter', weights: [400, 600], license: 'open', fallback: 'sans-serif' }],
  hashes: { editPlanHash: 'final-v1', configHash: 'prod-final', renderPlanHash: 'final-v1-render' },
  versions: { renderVersion: '11.0.0', provider: 'ffmpeg', providerVersion: '6.1.1' },
};

const assets = {};
selected.forEach((s, i) => { assets[`a${i + 1}`] = assetsManifest[s.sceneId]; });
const audioAssets = { vo: ctx('narration.wav') };
writeFileSync(ctx('renderplan-active.json'), JSON.stringify(plan, null, 2));

console.log('RENDERING FINAL v2 with', tlCaptions.length, 'subject-aligned captions, motion kinds:',
  [...new Set(videoTracks.flatMap((t) => t.motion.map((m) => m.kind)))].join(','));
const workDir = `${WORK_DIR}/render-work-v2`;
const manifest = await renderRenderPlan({ plan, assets, audioAssets, provider: 'ffmpeg', workDir, outputPath: ctx('shark-v2.mp4') });
console.log('V2_RENDER:', JSON.stringify({ durationMs: manifest.artifact.durationMs, size: manifest.artifact.sizeBytes, validation: manifest.validation.passed }));

// ---- Audio post: music bed + SFX, ducked under narration, remixed onto v2.
import { existsSync as _es } from 'node:fs';
let MUSIC_SRC = process.env.CINEFLOW_MUSIC_BED;
if (!MUSIC_SRC || !_es(MUSIC_SRC)) {
  const local = new URL('../assets/music/real-bed.wav', import.meta.url);
  MUSIC_SRC = existsSync(local.pathname) ? local.pathname : MUSIC_SRC;
}
if (!MUSIC_SRC || !_es(MUSIC_SRC)) {
  const fallback = '/home/ubuntu/cineflow/assets/music/real-bed.wav';
  MUSIC_SRC = _es(fallback) ? fallback : MUSIC_SRC;
}
if (!MUSIC_SRC || !_es(MUSIC_SRC)) throw new Error('CINEFLOW_MUSIC_BED not found');
const TOTAL_SEC = TOTAL_MS / 1000;

execFileSync('ffmpeg', ['-y', '-v', 'error', '-stream_loop', '2', '-i', MUSIC_SRC, '-t', String(TOTAL_SEC), '-af', 'volume=0.35,afade=t=in:d=2,afade=t=out:st=' + String(Math.max(0, TOTAL_SEC - 3)) + ':d=3', '-ar', '48000', '-ac', '2', ctx('music-bed.wav')], { timeout: 180000 });
execFileSync('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'anoisesrc=color=pink:amplitude=0.06:duration=' + String(TOTAL_SEC), '-af', 'lowpass=f=400,highpass=f=80,volume=0.5', '-ar', '48000', '-ac', '2', ctx('sfx-ambience.wav')], { timeout: 120000 });
execFileSync('ffmpeg', ['-y', '-v', 'error', '-i', ctx('narration.wav'), '-i', ctx('music-bed.wav'), '-i', ctx('sfx-ambience.wav'),
  '-filter_complex', '[1:a]volume=0.28[m];[2:a]volume=0.5[a];[0:a][m][a]amix=inputs=3:duration=longest:normalize=0[out]',
  '-map', '[out]', '-ar', '48000', '-ac', '2', ctx('audio-mix.wav')], { timeout: 180000 });
execFileSync('ffmpeg', ['-y', '-v', 'error', '-i', ctx('shark-v2.mp4'), '-i', ctx('audio-mix.wav'),
  '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', ctx('final.mp4')], { timeout: 180000 });

const finalDur = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', ctx('final.mp4')], { encoding: 'utf8' }).trim();
console.log(`FINAL_MP4_OK path=${ctx('final.mp4')} duration=${finalDur}s`);