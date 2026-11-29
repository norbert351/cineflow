#!/usr/bin/env node
/**
 * Build a short demo RenderPlan (3 scenes + captions + graphics + VO + music)
 * and the media manifest, then write both to /tmp for the Remotion preview
 * renderer. This is a standalone demonstration of the compositor path; the
 * real engine emits its own RenderPlan through the same stage contract.
 */
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const MUSIC_BED_PATH = fileURLToPath(new URL('../assets/music/real-bed.wav', import.meta.url));

const FPS = 30;
const W = 1920, H = 1080;
const TOTAL_MS = 13104; // narration length (edge-tts VO)

const scenes = [
  { id: 'vt-1', asset: 'demo:ocean', file: '/tmp/cfmedia/ocean.mp4', motion: 'push-in',  label: 'The Ocean',  startMs: 0 },
  { id: 'vt-2', asset: 'demo:city',  file: '/tmp/cfmedia/city.mp4',  motion: 'zoom',     label: 'The City',   startMs: Math.round(TOTAL_MS / 3) },
  { id: 'vt-3', asset: 'demo:desert',file: '/tmp/cfmedia/desert.mp4',motion: 'pull-out', label: 'The Desert', startMs: Math.round((2 * TOTAL_MS) / 3) },
];

// Per-scene duration (last scene absorbs rounding so windows sum to TOTAL_MS).
const durMs = scenes.map((s, i) => (i === scenes.length - 1 ? TOTAL_MS - s.startMs : scenes[i + 1].startMs - s.startMs));

const videoTracks = scenes.map((s, i) => ({
  id: s.id,
  kind: 'video',
  assetRef: s.asset,
  sourcePath: s.file,
  startMs: s.startMs,
  endMs: s.startMs + durMs[i],
  sourceInMs: 0,
  sourceOutMs: durMs[i],
  transform: { scale: 1, x: 0, y: 0, rotation: 0, opacity: 1, blendMode: 'normal' },
  motion: [{ kind: s.motion, startMs: s.startMs, endMs: s.startMs + durMs[i], from: {}, to: {} }],
  speed: 1,
}));

const transitions = scenes.slice(1).map((s, i) => ({
  id: `tr-${i + 1}`, atMs: s.startMs, type: 'hard-cut', durationMs: 0,
  fromTrackId: scenes[i].id, toTrackId: s.id,
}));

const captions = [
  { startMs: 0, endMs: Math.round(TOTAL_MS * 0.34), text: 'From the endless ocean to the towering city,', animation: 'fade-in' },
  { startMs: Math.round(TOTAL_MS * 0.34), endMs: Math.round(TOTAL_MS * 0.68), text: 'and on into the vast desert,', animation: 'fade-in' },
  { startMs: Math.round(TOTAL_MS * 0.68), endMs: TOTAL_MS, text: 'this is a journey through three striking landscapes.', animation: 'fade-in' },
];

const graphics = [
  { id: 'g1', kind: 'title', startMs: 0, endMs: 2800, text: 'OCEAN · CITY · DESERT',
    config: { position: 'bottom-center', fontFamily: 'Inter', fontSize: 64, fontWeight: 700, color: '#ffffff', background: 'rgba(0,0,0,0.45)', animation: 'fade-in' }, data: {} },
  ...scenes.map((s, i) => ({
    id: `g-${s.id}`, kind: 'lower-third', startMs: s.startMs + 400, endMs: s.startMs + durMs[i],
    text: s.label,
    config: { position: 'bottom-left', fontFamily: 'Inter', fontSize: 40, fontWeight: 600, color: '#ffffff', background: 'rgba(10,20,40,0.6)', animation: 'fade-in' }, data: {},
  })),
];

const audioTracks = [
  { id: 'at-vo', kind: 'voiceover', assetRef: 'demo:vo', sourcePath: '/tmp/cf-narration.mp3', startMs: 0, endMs: TOTAL_MS, volume: 1.0, fadeInMs: 150, fadeOutMs: 250 },
  { id: 'at-music', kind: 'music', assetRef: 'demo:music', sourcePath: MUSIC_BED_PATH, startMs: 0, endMs: TOTAL_MS, volume: 0.35, fadeInMs: 400, fadeOutMs: 500 },
];

const plan = {
  schemaVersion: '1.0.0',
  renderPlanId: 'cineflow-demo-remotion-001',
  editPlanId: 'edit-demo-r1',
  timelineId: 'timeline-demo-r1',
  project: {
    title: 'Ocean · City · Desert', durationMs: TOTAL_MS,
    resolution: { width: W, height: H }, fps: FPS, aspectRatio: '16:9', timecodeMode: 'non-drop-frame',
  },
  output: { format: 'mp4', videoCodec: 'h264', audioCodec: 'aac', quality: { crf: 20, preset: 'fast', audioBitrateKbps: 192 } },
  videoTracks,
  transitions,
  audioTracks,
  captions: { enabled: true, entries: captions },
  graphics,
  fonts: [{ family: 'Inter', weights: [400, 600, 700], license: 'open', fallback: 'sans-serif' }],
  hashes: { editPlanHash: 'demo-r1', configHash: 'demo', renderPlanHash: 'demo-r1-remotion' },
  versions: { renderVersion: 'preview-1', provider: 'remotion', providerVersion: '4.0.507' },
};

const media = {
  'demo:ocean': '/tmp/cfmedia/ocean.mp4',
  'demo:city': '/tmp/cfmedia/city.mp4',
  'demo:desert': '/tmp/cfmedia/desert.mp4',
  'demo:vo': '/tmp/cf-narration.mp3',
  'demo:music': MUSIC_BED_PATH,
};

writeFileSync('/tmp/cf-demo-plan.json', JSON.stringify(plan, null, 2));
writeFileSync('/tmp/cf-demo-media.json', JSON.stringify(media, null, 2));
console.log('demo plan written:', JSON.stringify({
  durationMs: TOTAL_MS, scenes: videoTracks.length, captions: captions.length,
  graphics: graphics.length, audioTracks: audioTracks.length, fps: FPS, res: `${W}x${H}`, provider: 'remotion',
}, null, 1));