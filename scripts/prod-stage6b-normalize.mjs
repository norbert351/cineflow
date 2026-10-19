// Fix: normalize all assets to uniform 30fps h264 so the concat demuxer times correctly.
import { readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { mkdirSync, existsSync } from 'node:fs';
import { ctx, WORK_DIR } from './lib/ctx.mjs';

const manifest = JSON.parse(readFileSync(ctx('assets-manifest.json'), 'utf8'));
const NORM_DIR = `${WORK_DIR}/assets-norm`;
mkdirSync(NORM_DIR, { recursive: true });

const normalized = {};
for (const [sceneId, src] of Object.entries(manifest)) {
  const dest = `${NORM_DIR}/${sceneId}.mp4`;
  // Force 30fps, h264, yuv420p, 1920x1080 (or scale to fit), faststart.
  execFileSync('ffmpeg', [
    '-y', '-v', 'error',
    '-i', src,
    '-vf', 'scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2:black,fps=30',
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-pix_fmt', 'yuv420p',
    '-an',
    '-movflags', '+faststart',
    dest,
  ], { timeout: 180000 });
  const fps = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=r_frame_rate', '-of', 'csv=p=0', dest], { encoding: 'utf8' }).trim();
  const dur = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', dest], { encoding: 'utf8' }).trim();
  normalized[sceneId] = dest;
  console.log(`${sceneId}: ${fps} fps, ${dur}s`);
}

writeFileSync(ctx('assets-norm.json'), JSON.stringify(normalized, null, 2));
console.log('NORMALIZED_OK');
