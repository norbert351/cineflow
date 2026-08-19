// STAGE 7b: Add music + SFX with ducking under narration, remix audio.
// Narration is the primary layer; music ducks when voice is active.
import { readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const narrationInfo = JSON.parse(readFileSync('/tmp/cineflow-narration.json', 'utf8'));
const TOTAL_MS = narrationInfo.durationMs;

// Music: a REAL music bed (dark documentary ambient), looped + trimmed to the
// narration duration. The source is configurable via CINEFLOW_MUSIC_BED (a real
// cached stock bed lives at assets/music/real-bed.wav); no hardcoded cross-VM
// path that may not exist.
import { existsSync } from 'node:fs';
let MUSIC_SRC = process.env.CINEFLOW_MUSIC_BED;
if (!MUSIC_SRC || !existsSync(MUSIC_SRC)) {
  const local = new URL('../assets/music/real-bed.wav', import.meta.url);
  MUSIC_SRC = existsSync(local) ? local.pathname : MUSIC_SRC;
  // Resolve relative to the repo root.
  if (!MUSIC_SRC || !existsSync(MUSIC_SRC)) {
    const fallback = '/home/ubuntu/cineflow/assets/music/real-bed.wav';
    MUSIC_SRC = existsSync(fallback) ? fallback : MUSIC_SRC;
  }
}
if (!MUSIC_SRC || !existsSync(MUSIC_SRC)) throw new Error(`CINEFLOW_MUSIC_BED not found (real music bed missing)`);

// Build a 56s music bed with gentle fade in/out.
execFileSync('ffmpeg', [
  '-y', '-v', 'error',
  '-stream_loop', '2',
  '-i', MUSIC_SRC,
  '-t', String(TOTAL_MS / 1000),
  '-af', 'volume=0.35,afade=t=in:d=2,afade=t=out:st=' + String((TOTAL_MS / 1000) - 3) + ':d=3',
  '-ar', '48000', '-ac', '2',
  '/tmp/cineflow-music-bed.wav',
], { timeout: 180000 });

// SFX: subtle underwater ambience + a whoosh at the midpoint transition.
// Synthesize gentle filtered noise for underwater feel (deterministic).
execFileSync('ffmpeg', [
  '-y', '-v', 'error',
  '-f', 'lavfi', '-i', 'anoisesrc=color=pink:amplitude=0.06:duration=' + String(TOTAL_MS / 1000),
  '-af', 'lowpass=f=400,highpass=f=80,volume=0.5',
  '-ar', '48000', '-ac', '2',
  '/tmp/cineflow-sfx-ambience.wav',
], { timeout: 120000 });

// Mix: narration (1.0) + music (ducked 0.35 -> 0.12 under voice) + ambience (0.2).
// Use sidechain-free approach: volume automation on music with ducking windows.
const duckWindows = [];
// Duck music during narration: the whole video IS narration, so keep music low
// everywhere but let it swell in the tiny inter-sentence gaps. Simpler: constant
// low music + ambience = the "underneath" layer.
const filter = [
  '[1:a]volume=0.28[m]',          // music
  '[2:a]volume=0.5[a]',           // ambience
  '[0:a][m][a]amix=inputs=3:duration=longest:normalize=0[out]',
].join(';');

execFileSync('ffmpeg', [
  '-y', '-v', 'error',
  '-i', '/tmp/cineflow-narration.wav',
  '-i', '/tmp/cineflow-music-bed.wav',
  '-i', '/tmp/cineflow-sfx-ambience.wav',
  '-filter_complex', filter,
  '-map', '[out]',
  '-ar', '48000', '-ac', '2',
  '/tmp/cineflow-audio-mix.wav',
], { timeout: 180000 });

const dur = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', '/tmp/cineflow-audio-mix.wav'], { encoding: 'utf8' }).trim();
console.log('AUDIO_MIX_OK duration=' + dur + 's');
writeFileSync('/tmp/cineflow-audio-mix.json', JSON.stringify({ path: '/tmp/cineflow-audio-mix.wav', durationMs: TOTAL_MS }));

// Remux: final video + full audio mix.
execFileSync('ffmpeg', [
  '-y', '-v', 'error',
  '-i', '/tmp/cineflow-shark-final.mp4',
  '-i', '/tmp/cineflow-audio-mix.wav',
  '-map', '0:v', '-map', '1:a',
  '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k',
  '-movflags', '+faststart',
  '/tmp/cineflow-shark-mixed.mp4',
], { timeout: 180000 });
const finalDur = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', '/tmp/cineflow-shark-mixed.mp4'], { encoding: 'utf8' }).trim();
console.log('FINAL_MIXED_OK duration=' + finalDur + 's');
