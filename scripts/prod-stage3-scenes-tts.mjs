// STAGE 3+4: Scene plan from script, then REAL Voicebox TTS narration.
// The measured audio duration becomes the timing authority.
import { readFileSync, writeFileSync } from 'node:fs';
import { VoiceboxProvider } from '../packages/providers/dist/index.js';
import { ctx } from './lib/ctx.mjs';

const script = JSON.parse(readFileSync(ctx('script.json'), 'utf8'));
const narration = script.narration;

// Split narration into per-beat sentences for scene mapping.
const sentences = narration
  .replace(/([.!?])\s+/g, '$1\n')
  .split('\n')
  .map((s) => s.trim())
  .filter(Boolean);

console.log('narration sentences:', sentences.length);
for (const [i, s] of sentences.entries()) console.log(`  [${i}] ${s.slice(0, 70)}...`);

// Scene plan: each scene maps to a narration beat with a clear visual purpose.
// PHASE 16 VISUAL DIRECTOR: modality is chosen per beat from the narration's
// exact need — NOT topic-keyword defaulting. Anatomy -> scientific-diagram,
// chemistry -> infographic, senses -> diagram, human comparison ->
// comparison-visual, etc. Semantic signatures prevent different-file-but-same-
// look repetition; arc stages give the sequence narrative progression.
const scenes = [
  { id: 's1', purpose: 'hook',   arcStage: 'HOOK',   visualType: 'wide-establishing', semanticSignature: { subject: 'shark', cameraAngle: 'wide', visualAction: 'gliding', environment: 'open-ocean', framing: 'wide' }, visualGoal: 'wide open-ocean establishing, a shark gliding in the distance — the mystery of the ancient predator', primarySubject: 'shark gliding', requiredVisualType: 'wide-establishing', motion: 'slow push-in' },
  { id: 's2', purpose: 'ancient', arcStage: 'ESTABLISHMENT', visualType: 'timeline', semanticSignature: { subject: 'deep-ocean', cameraAngle: 'distant', visualAction: 'still', environment: 'abyss', framing: 'wide' }, visualGoal: 'deep dark prehistoric ocean, timeline of 400 million years, ancient atmosphere', primarySubject: 'ancient ocean timeline', requiredVisualType: 'stock-video', motion: 'slow drift' },
  { id: 's3', purpose: 'skeleton', arcStage: 'EXPLANATION', visualType: 'scientific-diagram', semanticSignature: { subject: 'skeleton', cameraAngle: 'close', visualAction: 'comparison', environment: 'studio-dark', framing: 'close-up' }, visualGoal: 'cartilage skeleton anatomy, x-ray style comparison of bony vs cartilaginous skeleton', primarySubject: 'shark skeleton anatomy', requiredVisualType: 'stock-video', motion: 'pan across' },
  { id: 's4', purpose: 'buoyancy', arcStage: 'EXPLANATION', visualType: 'infographic', semanticSignature: { subject: 'buoyancy', cameraAngle: 'medium', visualAction: 'floating', environment: 'open-water', framing: 'medium' }, visualGoal: 'shark buoyancy, oily liver, sinking concept, fins and movement', primarySubject: 'shark fins and liver buoyancy', requiredVisualType: 'stock-video', motion: 'slow tilt' },
  { id: 's5', purpose: 'respiration', arcStage: 'ESCALATION', visualType: 'macro-footage', semanticSignature: { subject: 'gills', cameraAngle: 'extreme-close', visualAction: 'water-flow', environment: 'underwater', framing: 'close-up' }, visualGoal: 'shark gills macro, water flowing over gills, ram ventilation close-up', primarySubject: 'shark gills', requiredVisualType: 'macro-footage', motion: 'push-in on gills' },
  { id: 's6', purpose: 'chemistry', arcStage: 'EXPLANATION', visualType: 'infographic', semanticSignature: { subject: 'blood-chemistry', cameraAngle: 'macro', visualAction: 'molecular', environment: 'abstract', framing: 'macro' }, visualGoal: 'blood and seawater molecular comparison, osmotic concept, urea and TMAO', primarySubject: 'shark blood chemistry', requiredVisualType: 'stock-video', motion: 'slow zoom' },
  { id: 's7', purpose: 'senses', arcStage: 'REVEAL', visualType: 'scientific-diagram', semanticSignature: { subject: 'sensory-organs', cameraAngle: 'close', visualAction: 'detecting', environment: 'dark-water', framing: 'close-up' }, visualGoal: 'shark head sensing, ampullae of Lorenzini, bioelectric fields visualized', primarySubject: 'shark senses ampullae', requiredVisualType: 'stock-video', motion: 'close-up drift' },
  { id: 's8', purpose: 'payoff', arcStage: 'PAYOFF', visualType: 'comparison-visual', semanticSignature: { subject: 'human-vs-shark', cameraAngle: 'wide', visualAction: 'contrast', environment: 'ocean-surface', framing: 'wide' }, visualGoal: 'human silhouette vs shark, dramatic scale comparison, two worlds apart', primarySubject: 'human vs shark comparison', requiredVisualType: 'stock-video', motion: 'pull-back' },
];

// Map sentences to scenes by index (8 scenes, distributed).
const sentenceCount = sentences.length;
scenes.forEach((sc, i) => {
  const startIdx = Math.floor((i / scenes.length) * sentenceCount);
  const endIdx = Math.floor(((i + 1) / scenes.length) * sentenceCount);
  sc.sentenceRange = [startIdx, Math.min(endIdx, sentenceCount)];
  sc.narrationText = sentences.slice(startIdx, Math.min(endIdx, sentenceCount)).join(' ');
});

writeFileSync(ctx('scenes.json'), JSON.stringify({ scenes, narration }, null, 2));
console.log('\nscene plan:', scenes.length, 'scenes');
scenes.forEach((sc) => console.log(`  ${sc.id}: sentences ${sc.sentenceRange[0]}-${sc.sentenceRange[1]} | ${sc.purpose} | ${sc.visualGoal.slice(0, 50)}`));

// STAGE 4: REAL Voicebox TTS with the channel voice profile.
// The channel config carries the narrator identity; the provider enforces
// voice-profile compatibility (VOICE_PROFILE_INCOMPATIBLE instead of silent
// substitution). The measured audio duration is the timing authority.
console.log('\n== STAGE 4: VOICEBOX TTS ==');
const channelConfig = JSON.parse(readFileSync('configs/channels/documentary-deep-currents.json', 'utf8'));
const env = {};
for (const line of readFileSync('.env', 'utf8').split('\n')) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (m) env[m[1]] = m[2];
}
const tts = new VoiceboxProvider(
  { baseUrl: env.VOICEBOX_BASE_URL ?? 'http://127.0.0.1:17493', defaultProfile: channelConfig.voice?.voice ?? 'cineflow-narrator' },
  { timeoutMs: 25 * 60 * 1000, maxAttempts: 1 }
);
const audio = await tts.synthesize({
  text: narration,
  tenantId: 'cineflow-prod-test',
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
  artifactId: audio.artifactId.slice(0, 12) + '...',
}));

// Save audio + metadata for downstream stages.
writeFileSync(ctx('narration.wav'), audio.audio);
writeFileSync(ctx('narration.json'), JSON.stringify({
  durationMs: audio.durationMs,
  engine: audio.engine,
  model: audio.model,
  voiceId: audio.voiceId,
  artifactId: audio.artifactId,
}));
console.log('NARRATION_SAVED durationMs=' + audio.durationMs);
