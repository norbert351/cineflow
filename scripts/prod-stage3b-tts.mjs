// STAGE 4 (generic): REAL Voicebox TTS from the narration produced by the
// generic scene planner. The channel voice profile comes from the production
// context (never hardcoded). The measured audio duration is the timing authority.
import { readFileSync, writeFileSync } from 'node:fs';
import { VoiceboxProvider } from '../packages/providers/dist/index.js';

// Load production context (topic + channel config).
function loadContext() {
  try {
    return JSON.parse(readFileSync(process.env.CINEFLOW_PROD_CONTEXT ?? '/tmp/cineflow-prod-context.json', 'utf8'));
  } catch {
    return { topic: 'a topic', channelConfig: {} };
  }
}
const context = loadContext();
const channelConfig = context.channelConfig ?? {};

const data = JSON.parse(readFileSync('/tmp/cineflow-scenes.json', 'utf8'));
const narration = data.narration;
console.log('topic:', context.topic, '| narration words:', narration.split(/\s+/).length);

const env = {};
for (const line of readFileSync('.env', 'utf8').split('\n')) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (m) env[m[1]] = m[2];
}

console.log('\n== STAGE 4: VOICEBOX TTS ==');
const tts = new VoiceboxProvider(
  { baseUrl: env.VOICEBOX_BASE_URL ?? 'http://127.0.0.1:17493', defaultProfile: channelConfig.voice?.voice ?? 'cineflow-narrator' },
  { timeoutMs: 25 * 60 * 1000, maxAttempts: 1 }
);
const audio = await tts.synthesize({
  text: narration,
  tenantId: `cineflow-prod-${context.productionId ?? 'run'}`,
  voiceProfile: channelConfig.voiceProfile,   // channel narrator identity
  engine: 'kokoro',
  model: env.VOICEBOX_DEFAULT_MODEL_SIZE ?? '1.7B',
  profile: channelConfig.voice?.voice,
});
console.log('TTS OK:', JSON.stringify({
  durationMs: audio.durationMs,
  engine: audio.engine,
  model: audio.model,
  voiceId: audio.voiceId,
  bytes: audio.audio.length,
  artifactId: (audio.artifactId ?? '').slice(0, 12) + '...',
}));

writeFileSync('/tmp/cineflow-narration.wav', audio.audio);
writeFileSync('/tmp/cineflow-narration.json', JSON.stringify({
  durationMs: audio.durationMs,
  engine: audio.engine,
  model: audio.model,
  voiceId: audio.voiceId,
  artifactId: audio.artifactId,
}));
console.log('NARRATION_SAVED durationMs=' + audio.durationMs);
