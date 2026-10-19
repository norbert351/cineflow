#!/usr/bin/env node
/**
 * Remotion compositor driver — the "preview render" path for the tracking
 * editor (Track 1) and the compositor renderer (Track 2).
 *
 *   node scripts/remotion-preview.mjs --plan <plan.json> --media <manifest.json> [--out <path>]
 *
 * - Loads a RenderPlan (assetRef-based) + a media manifest (assetRef -> path).
 * - Injects `sourcePath` into every video/audio track from the manifest, so
 *   the same production plan that renderCommitments/ffmpeg uses can drive the
 *   Remotion compositor without changing the plan's schema.
 * - Auto-generates graphic overlays from the scene plan IF the plan carries
 *   none, so even a bare plan gets a usable compositor preview (this is what
 *   makes Remotion genuinely "a compositor" and not just a second ffmpeg).
 * - Renders headlessly through @remotion/renderer (compositor-linux binaries),
 *   probes the output with ffprobe, and writes a render manifest.
 */
import { readFileSync, writeFileSync, mkdirSync, statSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { renderWithRemotion } from '../packages/remotion/dist/index.js';

function arg(name, def) {
  const i = process.argv.indexOf(name);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : def;
}

const planPath = arg('--plan', '/tmp/cf-demo-plan.json');
const mediaPath = arg('--media', '/tmp/cf-demo-media.json');
const outPath = resolve(arg('--out', '/tmp/cf-remotion-preview.mp4'));

const plan = JSON.parse(readFileSync(planPath, 'utf8'));
const media = JSON.parse(readFileSync(mediaPath, 'utf8'));

function resolveTrack(track) {
  const base = { ...track };
  const src = track.sourcePath ?? (track.assetRef ? media[track.assetRef] : undefined);
  if (src) base.sourcePath = src;
  delete base.assetRef;
  return base;
}

// Inject source paths.
const videoTracks = plan.videoTracks.map(resolveTrack);
const audioTracks = plan.audioTracks.map(resolveTrack);

// Auto-generate graphics if the plan carries none: a title lower-third at the
// open and, when scenes are identifiable, a per-scene label. This is the
// compositor's value-add beyond bare montage.
function guessGraphics(p) {
  const g = [];
  const title = p.project?.title;
  if (title) {
    g.push({
      id: 'g-title', kind: 'title', startMs: 0, endMs: Math.min(3000, p.project.durationMs),
      text: title, config: { position: 'bottom-center', fontFamily: 'Inter', fontSize: 60, fontWeight: 700, color: '#ffffff', background: 'rgba(0,0,0,0.4)', animation: 'fade-in' }, data: {},
    });
  }
  const perScene = (p.videoTracks.length > 1 ? p.videoTracks.length : 0);
  for (let i = 0; i < perScene; i++) {
    const t = p.videoTracks[i];
    g.push({
      id: `g-scene-${i + 1}`, kind: 'lower-third', startMs: t.startMs + 300, endMs: t.endMs,
      text: `Scene ${i + 1}`, config: { position: 'bottom-left', fontFamily: 'Inter', fontSize: 38, fontWeight: 600, color: '#ffffff', background: 'rgba(10,20,40,0.6)', animation: 'fade-in' }, data: {},
    });
  }
  return g;
}
const graphics = (plan.graphics && plan.graphics.length ? plan.graphics : guessGraphics(plan));

const renderPlan = {
  ...plan,
  videoTracks,
  audioTracks,
  graphics,
};

console.log('Rendering via Remotion compositor…');
const t0 = Date.now();
const result = await renderWithRemotion(renderPlan, {
  entryDir: '/tmp/cf-remotion-entry',
  onProgress: (frame, total) => {
    if (frame % 30 === 0 || frame === total) process.stdout.write(`  frame ${frame}/${total}\r`);
  },
});
const renderMs = Date.now() - t0;

// Probe the real output.
const probe = JSON.parse(spawnSync('ffprobe', ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', result.outputPath], { encoding: 'utf8' }).stdout || '{}');
const vs = probe.streams?.find((s) => s.codec_type === 'video');
const as = probe.streams?.find((s) => s.codec_type === 'audio');

const manifest = {
  schemaVersion: '1.0.0',
  renderPlanId: plan.renderPlanId,
  editPlanId: plan.editPlanId,
  timelineId: plan.timelineId,
  artifact: {
    path: result.outputPath,
    sizeBytes: statSync(result.outputPath).size,
    durationMs: Math.round(Number(probe.format?.duration ?? 0) * 1000),
    resolution: { width: vs?.width ?? 0, height: vs?.height ?? 0 },
    fps: Number((vs?.avg_frame_rate ?? '0').split('/')[0]) / Number((vs?.avg_frame_rate ?? '1').split('/')[1] || 1) || 0,
    videoCodec: vs?.codec_name,
    audioStreams: as ? [{ codec: as.codec_name, channels: as.channels, sampleRate: as.sample_rate }] : [],
    hasAudio: Boolean(as),
  },
  provider: { id: 'remotion', version: plan.versions.providerVersion },
  render: { version: 'preview-1', durationMs: renderMs, startedAt: new Date(Date.now() - renderMs).toISOString(), finishedAt: new Date().toISOString() },
  validation: {
    passed: Boolean(probe.streams?.length),
    checks: [
      { name: 'output-exists', passed: Boolean(result.outputPath) },
      { name: 'has-video-stream', passed: Boolean(vs) },
      { name: 'has-audio-stream', passed: Boolean(as) },
      { name: 'matches-plan-duration', passed: Math.abs((Number(probe.format?.duration ?? 0) * 1000) - plan.project.durationMs) < 1500 },
    ],
    checksums: { sha256: '' },
  },
  reproducibility: {
    editPlanHash: plan.hashes.editPlanHash,
    renderPlanHash: plan.hashes.renderPlanHash ?? `${plan.renderPlanId}-r1`,
    assetHashes: Object.fromEntries(Object.entries(media).map(([k, p]) => [k, p])),
    configurationHash: plan.hashes.configHash,
    timestamp: new Date().toISOString(),
  },
};

mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath.replace(/\.mp4$/, '') + '-manifest.json', JSON.stringify(manifest, null, 2));
// Copy output to requested path if different from the renderer's default.
if (outPath !== result.outputPath) {
  const { copyFileSync } = await import('node:fs');
  copyFileSync(result.outputPath, outPath);
}

const valid = manifest.validation.checks.filter((c) => c.passed).length;
console.log('\nREMOTION_RENDER_DONE');
console.log(JSON.stringify({
  artifact: manifest.artifact,
  checks: manifest.validation.checks,
  checksPassed: `${valid}/${manifest.validation.checks.length}`,
  graphicsOverlays: graphics.length,
  renderMs,
}, null, 1) + `\nOUTPUT: ${outPath}`);