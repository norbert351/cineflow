#!/usr/bin/env node
/**
 * Voicebox probe. Detects whether a local Voicebox instance is available and,
 * when it is, generates a real 20-30 second narration and validates the audio
 * with ffprobe. This is the REAL VOICEBOX TEST gate from the TTS phase brief:
 *
 *   If unavailable: DO NOT fake a successful generation. Return
 *   VOICEBOX_NOT_RUNNING with clear setup instructions.
 *
 * Usage:
 *   node scripts/voicebox-probe.mjs [base-url] [profile]
 *   Default base URL: http://127.0.0.1:8000
 *
 * Exit codes:
 *   0   generation succeeded and audio validated
 *   2   VOICEBOX_NOT_RUNNING (service unreachable)
 *   3   generation or validation failed
 */
import { execFileSync } from 'node:child_process';

const BASE_URL = (process.argv[2] ?? 'http://127.0.0.1:8000').replace(/\/+$/, '');
const PROFILE = process.argv[3] ?? '';

const NARRATION = [
  'Deep beneath the surface, entire ecosystems thrive in total darkness. ',
  'Creatures here generate their own light, painting the abyss in flashes of blue and green. ',
  'Some fish carry lanterns on their heads, while others drift like living constellations. ',
  'This hidden world reminds us that discovery never ends, and that every expedition into the deep reveals something new.',
].join('');

function fail(code, message) {
  console.error(message);
  process.exit(code);
}

async function main() {
  // 1. Health. No reachable service = VOICEBOX_NOT_RUNNING, never a fake pass.
  let health;
  try {
    const response = await fetch(`${BASE_URL}/health`, { signal: AbortSignal.timeout(5000) });
    health = response.ok;
  } catch {
    health = false;
  }
  if (!health) {
    fail(
      2,
      [
        'VOICEBOX_NOT_RUNNING',
        `No voicebox service at ${BASE_URL}.`,
        '',
        'Setup instructions:',
        '  1. git clone https://github.com/jamiepine/voicebox',
        '  2. cd voicebox && python -m venv .venv && source .venv/bin/activate',
        '  3. pip install -r requirements.txt',
        '  4. python -m backend.main --port 8000   (or: just dev)',
        '  5. Create a voice profile in the UI, then re-run this probe:',
        `     node scripts/voicebox-probe.mjs ${BASE_URL} <profile-name>`,
      ].join('\n'),
    );
  }

  // 2. Resolve the profile.
  const profilesResponse = await fetch(`${BASE_URL}/profiles`, { signal: AbortSignal.timeout(5000) });
  const profiles = profilesResponse.ok ? await profilesResponse.json() : [];
  const profile = PROFILE
    ? profiles.find((p) => p.id === PROFILE || p.name === PROFILE)
    : profiles[0];
  if (!profile) {
    fail(3, `VOICE_NOT_FOUND: no profile${PROFILE ? ` '${PROFILE}'` : ''} on voicebox. Create one in the UI first.`);
  }

  // 3. Kick off generation. Use the profile's engine when it pins one
  //    (kokoro, luxtts, ...), otherwise fall back to qwen.
  const engine = profile.preset_engine ?? profile.default_engine ?? 'qwen';
  const generation = await fetch(`${BASE_URL}/generate`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      profile_id: profile.id,
      text: NARRATION,
      language: 'en',
      engine,
      model_size: '1.7B',
    }),
    signal: AbortSignal.timeout(15000),
  });
  if (!generation.ok) {
    fail(3, `GENERATION_FAILED: POST /generate -> ${generation.status} ${await generation.text()}`);
  }
  const { id: generationId } = await generation.json();

  // 4. Poll the SSE status stream until completion. CPU synthesis on a
  //    small box can take minutes for 20-30s of narration; allow 600s.
  const statusResponse = await fetch(`${BASE_URL}/generate/${generationId}/status`, { signal: AbortSignal.timeout(600000) });
  const statusBody = await statusResponse.text();
  const payloads = statusBody
    .split('\n')
    .filter((line) => line.startsWith('data: '))
    .map((line) => JSON.parse(line.slice(6)));
  const final = payloads[payloads.length - 1];
  if (!final || final.status === 'failed') {
    fail(3, `GENERATION_FAILED: status ${final?.status ?? 'unknown'} ${final?.error ?? ''}`);
  }
  if (final.status !== 'completed') {
    fail(3, `GENERATION_FAILED: stream ended at status ${final.status}`);
  }

  // 5. Fetch the audio.
  const audioResponse = await fetch(`${BASE_URL}/audio/${generationId}`, { signal: AbortSignal.timeout(30000) });
  if (!audioResponse.ok) {
    fail(3, `AUDIO_EMPTY: GET /audio/${generationId} -> ${audioResponse.status}`);
  }
  const audio = Buffer.from(await audioResponse.arrayBuffer());
  if (audio.length === 0) {
    fail(3, 'AUDIO_EMPTY: voicebox returned zero bytes');
  }

  // 6. Validate with ffprobe.
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const tmpFile = path.join(os.tmpdir(), `voicebox-probe-${generationId}.wav`);
  fs.writeFileSync(tmpFile, audio);
  let probe;
  try {
    probe = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', tmpFile], { encoding: 'utf8' }));
  } catch (error) {
    fail(3, `AUDIO_DECODE_FAILED: ffprobe could not decode ${tmpFile}: ${error.message}`);
  }
  const audioStream = probe.streams?.find((stream) => stream.codec_type === 'audio');
  const durationSec = Number(probe.format?.duration ?? audioStream?.duration ?? 0);
  const sampleRate = Number(audioStream?.sample_rate ?? 0);
  const channels = Number(audioStream?.channels ?? 0);
  if (!audioStream || durationSec <= 0 || !sampleRate || !channels) {
    fail(3, 'AUDIO_INVALID: ffprobe found no valid audio stream or duration');
  }

  console.log(JSON.stringify({
    status: 'VOICEBOX_OK',
    voicebox: 'jamiepine/voicebox (local)',
    engine,
    model: '82M (Kokoro)',
    voice: profile.name,
    profileId: profile.id,
    generationId,
    audioBytes: audio.length,
    durationSec,
    sampleRate,
    channels,
    ffprobe: 'validated',
    timing: 'duration from voicebox status; word timestamps not exposed by this service',
  }, null, 2));
  fs.unlinkSync(tmpFile);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
