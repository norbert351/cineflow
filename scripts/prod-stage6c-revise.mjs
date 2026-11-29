#!/usr/bin/env node
/**
 * STAGE 6c REVISION: targeted asset rejection & replacement.
 *
 *   node scripts/prod-stage6c-revise.mjs --rejected <rejected-scenes.json>
 *
 * Inputs (scoped to this production's work dir, i.e. scripts/lib/ctx.mjs):
 *   - visual.json          stage5 selection (per-scene asset records)
 *   - rejected-scenes.json [{ sceneId, reason }]  scenes whose current asset
 *                          failed creative/visual QA (e.g. narration↔imagery
 *                          mismatch flagged by the vision gate)
 * Behavior:
 *   - For EVERY rejected scene: re-search the Pexels provider using the
 *     scene's OWN subject query, skipping every id already used anywhere in
 *     the production (plus this scene's current asset), pick the best fresh
 *     alternative, download + normalize it (uniform 1080p/30fps), and update
 *     visual.json + assets-manifest.json + assets-norm.json.
 *   - Non-rejected scenes are left untouched (their render cache stays hot).
 * This closes the "Visual rejection / replacement -> Render again -> Final QA"
 * loop: the engine calls this before re-running stage7c (re-render) and stage8
 * (re-QA), bounded by CINEFLOW_MAX_REVISIONS.
 */
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { PexelsProvider } from '../packages/providers/dist/index.js';
import { ctx, WORK_DIR } from './lib/ctx.mjs';

function arg(name, def) {
  const i = process.argv.indexOf(name);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : def;
}
const rejectedPath = arg('--rejected', ctx('rejected-scenes.json'));
if (!existsSync(rejectedPath)) { console.log('REVISE_SKIP no rejected scenes'); process.exit(0); }

const env = {};
try {
  for (const line of readFileSync(new URL('../.env', import.meta.url), 'utf8').split('\n')) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m) env[m[1]] = m[2];
  }
} catch { /* optional */ }

const { selected } = JSON.parse(readFileSync(ctx('visual.json'), 'utf8'));
const rejected = JSON.parse(readFileSync(rejectedPath, 'utf8'));
if (!Array.isArray(rejected) || rejected.length === 0) { console.log('REVISE_SKIP empty rejected set'); process.exit(0); }

// ids already used anywhere in this production, so a replacement must differ.
const usedIds = new Set(selected.map((s) => s.asset?.providerItemId).filter(Boolean));
const queryForScene = (s) => String(s.query || s.primarySubject || s.rationale || s.visualType || 'wildlife')
  .replace(/[^\w\s-]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);

const pexels = new PexelsProvider({ apiKey: env.PEXELS_API_KEY }, {});
const ASSETS_DIR = `${WORK_DIR}/assets`;
const NORM_DIR = `${WORK_DIR}/assets-norm`;
mkdirSync(ASSETS_DIR, { recursive: true });
mkdirSync(NORM_DIR, { recursive: true });

async function replaceScene(scene, reason) {
  const query = queryForScene(scene);
  const results = await pexels.search({ query, kind: 'video', limit: 12 });
  const old = scene.asset?.providerItemId;
  // Prefer landscape, HD-ish footage; penalize portrait and tiny frames so a
  // replacement is actually usable in a 16:9 render (not a vertical thumbnail).
  const candidates = (results ?? [])
    .filter((v) => v.kind === 'video')
    .map((v) => {
      const durationMs = v.durationMs ?? 0;
      const w = v.width ?? 0, h = v.height ?? 0;
      let score = 10;
      if (usedIds.has(v.providerItemId)) score -= 8;            // reuse penalty
      if (v.providerItemId === old) score -= 20;                // hard-skip current
      if (h > w) score -= 5;                                    // portrait penalized
      if (w > 0 && w < 640) score -= 3;                         // too small
      if (w > 0 && w < 960) score -= 2;
      if (durationMs > 0 && durationMs < 3000) score -= 2;
      if (durationMs > 15000) score -= 1;
      return { v, score };
    })
    .sort((a, b) => b.score - a.score);

  let picked = null;
  for (const candidate of candidates) {           // download attempts, best first
    if (candidate.score < 2) continue;
    try {
      const rawDest = `${ASSETS_DIR}/${scene.sceneId}-v${(scene.revision ?? 0) + 1}.mp4`;
      execFileSync('curl', ['-sSL', '-o', rawDest, candidate.v.downloadUrl ?? candidate.v.url], { timeout: 120000 });
      // Validate the download is real media (>1KB), else try the next candidate.
      const probe = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type,width,height', '-of', 'json', rawDest], { encoding: 'utf8' });
      const streams = JSON.parse(probe).streams ?? [];
      const vs = streams.find((x) => x.codec_type === 'video');
      if (!vs || !vs.codec_type) throw new Error('downloaded file is not a valid video');
      picked = candidate;
      scene.asset = {
        provider: 'pexels', providerItemId: candidate.v.providerItemId, kind: 'video',
        url: candidate.v.url, downloadUrl: candidate.v.downloadUrl, durationMs: candidate.v.durationMs ?? 0,
        width: candidate.v.width ?? 0, height: candidate.v.height ?? 0, score: candidate.score,
        reuse: usedIds.has(candidate.v.providerItemId),
        revisionReason: typeof reason === 'string' ? reason.slice(0, 120) : String(reason ?? ''),
      };
      usedIds.add(candidate.v.providerItemId);
      scene.revision = (scene.revision ?? 0) + 1;
      const normDest = `${NORM_DIR}/${scene.sceneId}-v${scene.revision}.mp4`;
      execFileSync('ffmpeg', [
        '-y', '-v', 'error', '-i', rawDest,
        '-vf', 'scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2:black,fps=30',
        '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-pix_fmt', 'yuv420p', '-an', '-movflags', '+faststart', normDest,
      ], { timeout: 180000 });
      console.log(`  ${scene.sceneId}: replaced ${old ?? 'none'} -> ${scene.asset.providerItemId} (${scene.asset.downloadUrl})`);
      return true;
    } catch (e) {
      console.log(`  ${scene.sceneId}: candidate ${candidate.v.providerItemId} failed (${e instanceof Error ? e.message.slice(0, 70) : e}); trying next`);
    }
  }
  console.log(`  ${scene.sceneId}: no usable replacement for "${query}" (kept current)`);
  return false;
}

async function main() {
  console.log('REVISION_PASS rejected scenes:', rejected.map((r) => r.sceneId).join(', '));
  const byId = new Map(selected.map((s) => [s.sceneId, s]));
  const replaced = [];
  for (const r of rejected) {
    const scene = byId.get(r.sceneId);
    if (!scene) { console.log(`  ${r.sceneId}: not found in visual.json (skip)`); continue; }
    try {
      if (await replaceScene(scene, r.reason)) replaced.push(r.sceneId);
    } catch (e) {
      console.log(`  ${r.sceneId}: replace failed: ${e instanceof Error ? e.message : e}`);
    }
    await new Promise((res) => setTimeout(res, 500));
  }

  writeFileSync(ctx('visual.json'), JSON.stringify({ selected, findings: [] }, null, 2));

  if (replaced.length > 0) {
    // Refresh manifests: assets-norm now maps sceneId -> revisioned normalized file.
    const norm = {};
    for (const s of selected) {
      const rev = s.revision ?? 0;
      const p = rev > 0 ? `${NORM_DIR}/${s.sceneId}-v${rev}.mp4` : `${NORM_DIR}/${s.sceneId}.mp4`;
      if (existsSync(p)) norm[s.sceneId] = p;
    }
    writeFileSync(ctx('assets-norm.json'), JSON.stringify(norm, null, 2));
    const mf = {};
    for (const s of selected) {
      if (!s.asset) continue;
      const rev = s.revision ?? 0;
      const p = `${ASSETS_DIR}/${s.sceneId}${rev > 0 ? `-v${rev}` : ''}.mp4`;
      if (existsSync(p)) mf[s.sceneId] = p;
    }
    writeFileSync(ctx('assets-manifest.json'), JSON.stringify(mf, null, 2));
  }

  console.log(`REVISION_DONE replaced=${replaced.length}/${rejected.length}`);
  writeFileSync(ctx('revision-history.json'), JSON.stringify(
    { at: new Date().toISOString(), rejected, replaced },
    null, 2,
  ));
}
main().catch((e) => { console.error('REVISION_FAILED', e); process.exit(1); });