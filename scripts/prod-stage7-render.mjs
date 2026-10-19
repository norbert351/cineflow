// STAGE 7: Timeline + RenderPlan + REAL render via CineFlow's renderer pipeline.
// Narration duration (measured) is the timing authority. 8 scenes, per-beat motion,
// captions from narration, voiceover + music audio mix, ffmpeg render.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { renderRenderPlan } from '../packages/renderer/dist/index.js';
import { runFfmpegOrThrow, probeMedia } from '../packages/ffmpeg/dist/index.js';
import { ctx, WORK_DIR } from './lib/ctx.mjs';

const narration = JSON.parse(readFileSync(ctx('narration.json'), 'utf8'));
const script = JSON.parse(readFileSync(ctx('script.json'), 'utf8'));
const { selected } = JSON.parse(readFileSync(ctx('visual.json'), 'utf8'));
const assetsManifest = JSON.parse(readFileSync(ctx('assets-norm.json'), 'utf8'));

const TOTAL_MS = narration.durationMs; // measured narration = timing authority
const FPS = 30;
const W = 1920, H = 1080;
const nScenes = selected.length;

// PHASE 16: scene durations proportional to each scene's narration share
// (sentence count). Cuts happen on story beats — the hook scene ends when the
// hook narration ends, so the first visual change lands inside the opening
// window instead of a fixed equal slice.
const scenePlanData = JSON.parse(readFileSync(ctx('scenes.json'), 'utf8')).scenes;
const sentenceCounts = scenePlanData.map((s) => ((s.sentenceRange?.[1] ?? 0) - (s.sentenceRange?.[0] ?? 0)) || 1);
const totalShares = sentenceCounts.reduce((sum, n) => sum + n, 0);
const sceneDurMs = scenePlanData.map((_, i) => Math.round((TOTAL_MS * sentenceCounts[i]) / totalShares));
const sceneStartAt = (i) => sceneDurMs.slice(0, i).reduce((sum, d) => sum + d, 0);

// Per-scene motion: vary the camera language by scene purpose/visualType (no
// uniform Ken Burns and no hardcoded topic map). A stable, purposeful move per
// scene derived generically from its arc stage.
const motionForScene = (scene, i, durMs) => {
  const arc = String(scene.arcStage ?? scene.purpose ?? '').toLowerCase();
  const vt = String(scene.visualType ?? '').toLowerCase();
  if (arc.startsWith('open') || arc.startsWith('hook')) return [{ kind: 'push-in', startMs: 0, endMs: durMs, strength: 0.04 }];
  if (arc.startsWith('payoff') || arc === 'climax') return [{ kind: 'pull-back', startMs: 0, endMs: durMs, strength: 0.05 }];
  if (vt.includes('diagram') || vt.includes('infographic')) return [{ kind: 'pan', startMs: 0, endMs: durMs, x: 0.02 }];
  if (i % 3 === 1) return [{ kind: 'drift', startMs: 0, endMs: durMs, x: -0.02, y: 0 }];
  if (i % 3 === 2) return [{ kind: 'tilt', startMs: 0, endMs: durMs, y: 0.02 }];
  return [{ kind: 'zoom-slow', startMs: 0, endMs: durMs, strength: 0.03 }];
};
const MOTION = selected.map((s, i) => ({ sceneId: s.sceneId, motion: motionForScene(s, i, sceneDurMs[i]) }));

// Caption entries: one caption per scene, timed to the scene's OWN window and
// carrying the scene's OWN narration text (subject-aligned). This fixes the
// accuracy bug where captions were split evenly across the whole narration and
// could show text that contradicts the footage on screen. Each scene's
// narration is produced by the scene planner from its story beat + subject, so
// the caption matches the clip chosen for that scene.
const captions = scenePlanData.map((sc, i) => ({
  startMs: sceneStartAt(i),
  endMs: i === scenePlanData.length - 1 ? TOTAL_MS : sceneStartAt(i + 1),
  text: (sc.narrationText || sc.visualGoal || script.narration).slice(0, 140),
  animation: 'none',
}));

// Video tracks: 8 scenes, hard cuts, per-purpose motion, story-beat durations.
const videoTracks = selected.map((s, i) => {
  const startMs = sceneDurMs.slice(0, i).reduce((sum, d) => sum + d, 0);
  const endMs = i === nScenes - 1 ? TOTAL_MS : sceneDurMs.slice(0, i + 1).reduce((sum, d) => sum + d, 0);
  const duration = endMs - startMs;
  return {
    id: `vt-${i + 1}`,
    kind: 'video',
    assetRef: `a${i + 1}`,
    startMs,
    endMs,
    sourceInMs: 0,
    sourceOutMs: duration,
    transform: { scale: 1, x: 0, y: 0, rotation: 0, opacity: 1, blendMode: 'normal' },
    motion: MOTION[s.purpose] ?? [],
    freezeFrameMs: undefined,
    speed: 1,
  };
});

const transitions = [];
const sceneStartMs = (i) => sceneDurMs.slice(0, i).reduce((sum, d) => sum + d, 0);
for (let i = 1; i < nScenes; i++) {
  transitions.push({ id: `tr-${i}`, atMs: sceneStartMs(i), type: 'hard-cut', durationMs: 0, fromTrackId: `vt-${i}`, toTrackId: `vt-${i + 1}` });
}

// Audio: voiceover (the real TTS) + music bed.
const audioTracks = [
  { id: 'at-vo', kind: 'voiceover', assetRef: 'vo', startMs: 0, endMs: TOTAL_MS, volume: 1, fadeInMs: 200, fadeOutMs: 300 },
];

const plan = {
  schemaVersion: '1.0.0',
  renderPlanId: 'cineflow-prod-shark-001',
  editPlanId: 'edit-shark-001-v1',
  timelineId: 'timeline-shark-001',
  project: { title: script.title, durationMs: TOTAL_MS, resolution: { width: W, height: H }, fps: FPS, aspectRatio: '16:9' },
  output: { format: 'mp4', videoCodec: 'h264', audioCodec: 'aac' },
  videoTracks,
  transitions,
  audioTracks,
  captions: { enabled: true, entries: captions },
  graphics: [],
  fonts: [{ family: 'Inter', weights: [400, 600], license: 'open', fallback: 'sans-serif' }],
  hashes: { editPlanHash: 'shark-001', configHash: 'prod-test', renderPlanHash: 'shark-001-render-v1' },
  versions: { renderVersion: '11.0.0', provider: 'ffmpeg', providerVersion: '6.1.1' },
};

writeFileSync(ctx('renderplan.json'), JSON.stringify(plan, null, 2));
console.log('RenderPlan built:', JSON.stringify({
  scenes: videoTracks.length, durationMs: TOTAL_MS, captions: captions.length,
  transitions: transitions.length, motionKinds: [...new Set(videoTracks.flatMap((t) => t.motion.map((m) => m.kind)))],
}));

// Asset map: a1..a8 -> local files; vo -> narration wav.
const assets = {};
selected.forEach((s, i) => { assets[`a${i + 1}`] = assetsManifest[s.sceneId]; });
const audioAssets = { vo: ctx('narration.wav') };

// Verify all assets exist and are decodable.
for (const [k, p] of Object.entries(assets)) {
  if (!existsSync(p) || !p) throw new Error(`missing asset ${k}: ${p}`);
  const probe = await probeMedia(p);
  console.log(`  ${k}: ${p.split('/').pop()} (${probe?.format?.duration ?? '?'}s)`);
}

// Execute the REAL render pipeline (ffmpeg provider).
console.log('\n== RENDER ==');
const workDir = `${WORK_DIR}/render-work`;
mkdirSync(workDir, { recursive: true });
const t0 = Date.now();
const manifest = await renderRenderPlan({
  plan,
  assets,
  audioAssets,
  provider: 'ffmpeg',
  workDir,
  outputPath: ctx('shark-final.mp4'),
});
const renderMs = Date.now() - t0;
console.log('RENDER_MANIFEST:', JSON.stringify({
  artifact: manifest.artifact?.path,
  durationMs: manifest.artifact?.durationMs,
  sizeBytes: manifest.artifact?.sizeBytes,
  hasAudio: manifest.artifact?.hasAudio,
  validation: manifest.validation,
  renderMs,
}, null, 1).slice(0, 900));

writeFileSync(ctx('render-manifest.json'), JSON.stringify(manifest, null, 2));
console.log('RENDER_DONE');
