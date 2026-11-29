#!/usr/bin/env node
/**
 * Vision-based creative QA — narration ↔ imagery alignment.
 *
 *   node scripts/remotion-vision-qa.mjs --video <mp4> --narration <scenes.json> [--out <json>] [--frames-per-scene 1]
 *
 * - Reads OPENAI_BASE_URL / OPENAI_API_KEY / OPENAI_MODEL from ../.env (the
 *   Gemini OpenAI-compatible endpoint already configured for the pipeline).
 * - Extracts one frame per scene window (ffmpeg -> JPEG -> base64 data URL).
 * - Asks the vision model to score how well the imagery matches the narration
 *   for that moment and to flag misalignment.
 * - Aggregates per-scene scores into an overall creative-alignment report.
 *
 * This closes the gap where the deterministic QA stack checks TECHNICAL
 * health (black/frozen/silence/scene-change) but never whether the pictures
 * actually match the words. It slots beside scripts/prod-stage8-qa.mjs.
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { execFileSync } from 'node:child_process';

function arg(name, def) {
  const i = process.argv.indexOf(name);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : def;
}

const videoPath = arg('--video');
const narrationPath = arg('--narration');
const outPath = arg('--out', '/tmp/cf-vision-qa-report.json');
const framesPerScene = Number(arg('--frames-per-scene', '1'));

if (!videoPath || !narrationPath) {
  console.error('usage: remotion-vision-qa.mjs --video <mp4> --narration <scenes.json> [--out <json>]');
  process.exit(1);
}

if (!existsSync(videoPath)) { console.error('video not found:', videoPath); process.exit(1); }

// ---- env (process.env wins; .env fallback) ----
const env = {};
try {
  for (const line of readFileSync(new URL('../.env', import.meta.url), 'utf8').split('\n')) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m) env[m[1]] = m[2];
  }
} catch { /* optional */ }
const cfg = (k) => process.env[k] ?? env[k];
const base = cfg('OPENAI_BASE_URL') ?? 'https://api.openai.com/v1';
const url = `${base.replace(/\/+$/, '')}/chat/completions`;
const apiKey = cfg('OPENAI_API_KEY');
const model = cfg('OPENAI_MODEL') ?? 'gemini-flash-lite-latest';
if (!apiKey) { console.error('OPENAI_API_KEY not configured'); process.exit(1); }

const scenes = JSON.parse(readFileSync(narrationPath, 'utf8'));
if (!Array.isArray(scenes) || scenes.length === 0) { console.error('narration file must be an array of {startMs,endMs,text}'); process.exit(1); }

const SAMPLES_DIR = join(dirname(outPath), 'vision-frames');
mkdirSync(SAMPLES_DIR, { recursive: true });

function extractFrame(scene, index) {
  const atSec = ((scene.startMs + scene.endMs) / 2) / 1000;
  const out = join(SAMPLES_DIR, `scene-${index}.jpg`);
  execFileSync('ffmpeg', ['-y', '-ss', String(atSec), '-i', videoPath, '-frames:v', '1', '-q:v', '3', out], { stdio: 'ignore' });
  return out;
}

async function ask(model, system, parts) {
  const body = {
    model,
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: parts },
    ],
    temperature: 0,
  };
  const res = await fetch(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (res.status !== 200) {
    const text = await res.text();
    throw new Error(`vision request failed (${res.status}): ${text.slice(0, 300)}`);
  }
  const data = await res.json();
  return data.choices?.[0]?.message?.content ?? '';
}

const SYSTEM = `You are a video creative director reviewing a rendered documentary montage.
For each frame + narration snippet you are shown, judge whether the IMAGERY matches
the narration and supports the story at that moment. Consider subject matter, setting,
and whether a viewer would find the pairing coherent and evocative. Be honest: a
stock clip that mismatches the narration topic should score low even if it looks pretty.
Respond with ONLY a JSON object, no prose, in this exact shape:
{"score": <integer 0-10>, "aligned": <boolean>, "notes": "<one short sentence>"}`;

const perScene = [];
for (let i = 0; i < scenes.length; i++) {
  const s = scenes[i];
  const frame = extractFrame(s, i);
  const b64 = readFileSync(frame).toString('base64');
  const dataUrl = `data:image/jpeg;base64,${b64}`;
  const parts = [
    { type: 'text', text: `Narration spoken at this moment: "${s.text || '(no narration for this segment)'}"`.slice(0, 1200) },
    { type: 'image_url', image_url: { url: dataUrl } },
  ];
  let result = { score: null, aligned: null, notes: 'analysis unavailable' };
  try {
    const raw = await ask(model, SYSTEM, parts);
    const m = raw.match(/\{[\s\S]*\}/);
    if (m) result = { ...result, ...JSON.parse(m[0]) };
  } catch (e) {
    console.error(`scene ${i} analysis failed:`, e.message);
    result.notes = e.message;
  }
  perScene.push({ sceneIndex: i, startMs: s.startMs, endMs: s.endMs, ...result });
  console.log(`scene ${i}: score=${result.score} aligned=${result.aligned} — ${result.notes}`);
}

const scored = perScene.filter((p) => typeof p.score === 'number');
const overall = scored.length
  ? Math.round((scored.reduce((a, p) => a + p.score, 0) / scored.length) * 10) / 10
  : null;
const alignedCount = perScene.filter((p) => p.aligned).length;

const report = {
  schemaVersion: '1.0.0',
  videoPath,
  model,
  provider: 'vision-openai-compat',
  framesPerScene,
  perScene,
  scores: {
    overall, alignedCount, sceneCount: perScene.length,
    alignmentRatio: perScene.length ? Math.round((alignedCount / perScene.length) * 100) : null,
  },
  decision: typeof overall === 'number' && overall >= 6 ? 'PASS' : (typeof overall === 'number' ? 'REVIEW_REQUIRED' : 'UNKNOWN'),
};

writeFileSync(outPath, JSON.stringify(report, null, 2));
console.log('\nVISION_QA_COMPLETE');
console.log(JSON.stringify({
  overall: report.scores.overall, aligned: `${report.scores.alignedCount}/${report.scores.sceneCount}`, decision: report.decision,
}, null, 1));
console.log(`report: ${outPath}`);