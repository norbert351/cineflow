#!/usr/bin/env node
/**
 * Agent-to-agent real production test driver.
 *
 * Boots the REAL CineFlow server (real engine — NOT noop), seeds a Deep
 * Currents channel + agent key, then drives the ACTUAL Agent API over HTTP:
 *   create production -> start -> poll status -> video result
 *
 * No shortcuts: real LLM -> Voicebox -> Pexels -> ffmpeg -> QA through the
 * shared ProductionService. Only the topic/environment differs.
 *
 *   node scripts/agent-prod-test.mjs
 */
import { spawn } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Database, PostgresRepositories, PostgresAgentKeyStore, generateAgentKey } from '../packages/platform/dist/index.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const PORT = Number(process.env.PROD_PORT ?? 8095);
const BASE = `http://127.0.0.1:${PORT}`;
const iso = new Date().toISOString();
const stamp = Date.now().toString(36);
const orgId = `deep-org-${stamp}`;
const userId = `deep-user-${stamp}`;
const channelId = `deep-ch-${stamp}`;

const TOPIC = process.env.PROD_TOPIC ?? 'Why the Deepest Part of the Ocean Is Still Almost Completely Unknown';

// Seed identity + channel (Deep Currents / Science-Nature Documentary).
const db = new Database({ host: '127.0.0.1', port: 5434, database: 'cineflow', user: 'cineflow_app', password: 'cineflow_app_2026' });
const repo = new PostgresRepositories(db);
const agentKeys = new PostgresAgentKeyStore(db);
await repo.users.create({ schemaVersion: '1.0.0', userId, email: `deep-${stamp}@cineflow.test`, displayName: 'Deep Currents', accountStatus: 'ACTIVE', createdAt: iso });
await repo.organizations.create({ schemaVersion: '1.0.0', organizationId: orgId, name: 'Deep Currents Studios', ownerUserId: userId, createdAt: iso, status: 'ACTIVE' });
await repo.memberships.add({ organizationId: orgId, userId, role: 'OWNER', joinedAt: iso });
await repo.channels.create({
  schemaVersion: '1.0.0', channelId, organizationId: orgId, name: 'Deep Currents', niche: 'documentary',
  language: 'en', audience: 'General YouTube (16-40)', status: 'ACTIVE', createdAt: iso, updatedAt: iso,
});
await db.tx({ organizationId: orgId }, (q) =>
  q`INSERT INTO channel_voice_profiles (organization_id, channel_id, voice_profile) VALUES (${orgId}, ${channelId}, ${JSON.stringify({
    voiceCharacter: 'deep, mature, calm, authoritative, cinematic', delivery: 'measured documentary narration',
    energy: 'low-to-medium', emotion: 'controlled curiosity', pace: 'deliberate', authority: 'high', warmth: 'moderate',
    drama: 'subtle', pauseStyle: 'natural strategic pauses', avoid: ['cheerful commercial voice', 'exaggerated enthusiasm', 'robotic cadence', 'childish tone', 'overly dramatic trailer voice'],
  })}) ON CONFLICT (organization_id, channel_id) DO UPDATE SET voice_profile = EXCLUDED.voice_profile`);
await db.tx({ organizationId: orgId }, (q) =>
  q`INSERT INTO channel_editorial_profiles (organization_id, channel_id, editorial_style) VALUES (${orgId}, ${channelId}, ${JSON.stringify({
    visualLanguage: 'cinematic modern documentary', pacingStyle: 'measured', cutStyle: 'motivated', transitionStyle: 'natural',
    motionStyle: 'purposeful', captionStyle: 'clean restrained', musicStyle: 'supportive with emotional arc', sfxStyle: 'subtle reason-driven',
    colorStyle: 'deep cinematic', narrationStyle: 'authoritative calm intelligent', openingStyle: 'cold open on central mystery', endingStyle: 'earned reveal',
    visualDensity: 'balanced', assetReuseLimit: 1, preferredVisualTypes: ['stock-video', 'macro-footage', 'scientific-diagram', 'infographic', 'map', 'comparison-visual', 'satellite-imagery', 'typography', 'motion-graphic'],
  })}) ON CONFLICT (organization_id, channel_id) DO UPDATE SET editorial_style = EXCLUDED.editorial_style`);

// Agent key with production + artifact + quality scopes (no publish scopes).
const ak = generateAgentKey('cf_');
await agentKeys.create({ schemaVersion: '1.0.0', keyId: `deep-key-${stamp}`, organizationId: orgId, label: 'Deep Agent', keyHash: ak.keyHash, scopes: ['production:create', 'production:read', 'production:control', 'artifact:read', 'quality:read', 'channel:read'], status: 'ACTIVE', createdAt: iso });
const AUTH = { 'content-type': 'application/json', authorization: `Bearer ${ak.rawKey}` };

// Boot the REAL server (real engine, no noop).
const server = spawn('node', [join(ROOT, 'apps/api/server.mjs')], {
  cwd: ROOT,
  env: { ...process.env, CINEFLOW_PORT: String(PORT), CINEFLOW_PG_HOST: '127.0.0.1', CINEFLOW_PG_PORT: '5434', CINEFLOW_PG_DATABASE: 'cineflow', CINEFLOW_PG_USER: 'cineflow_app', CINEFLOW_PG_PASSWORD: 'cineflow_app_2026', CINEFLOW_PG_SSL: '' },
});
let up = false;
for (let i = 0; i < 40; i++) {
  try { const r = await fetch(`${BASE}/health`); if (r.ok) { up = true; break; } } catch {}
  await new Promise((r) => setTimeout(r, 250));
}
if (!up) { console.error('server failed to start'); process.exit(1); }
console.log('server up on', PORT);

// Create + start the real production via the Agent API.
const create = await fetch(`${BASE}/v1/productions`, { method: 'POST', headers: AUTH, body: JSON.stringify({ channelId, projectId: '', topic: TOPIC, duration: '8-10 minutes', audience: 'General YouTube 16-40', instructions: 'Premium cinematic documentary; central mystery from genuine knowledge gaps; every visual must support narration; no stock-keyword slideshow.' }) });
const created = await create.json();
const productionId = created?.productionId;
console.log('CREATED', create.status, productionId ?? JSON.stringify(created));

if (!productionId) { console.error('create failed'); server.kill(); await db.end(); process.exit(1); }

const start = await fetch(`${BASE}/v1/productions/${productionId}/start`, { method: 'POST', headers: AUTH });
console.log('START', start.status);
const startedAt = Date.now();

// Poll status to a terminal state (long-run budget).
const terminal = new Set(['VIDEO_READY', 'FAILED', 'REVISION_REQUIRED', 'CANCELLED']);
const deadline = Date.now() + 60 * 60 * 1000;
let status = '';
let final;
while (Date.now() < deadline) {
  try {
    const s = await fetch(`${BASE}/v1/productions/${productionId}/status`, { headers: AUTH });
    const j = await s.json();
    const st = j?.overallStatus ?? j?.status ?? j?.run?.status;
    status = JSON.stringify(j);
    if (terminal.has(String(st))) { final = j; break; }
  } catch {}
  await new Promise((r) => setTimeout(r, 8000));
}
console.log('ELAPSED_SEC', Math.round((Date.now() - startedAt) / 1000));
console.log('FINAL_STATUS', status);

// Report artifacts.
if (final) {
  const art = await fetch(`${BASE}/v1/productions/${productionId}/artifacts`, { headers: AUTH });
  let arts = null; try { arts = await art.json(); } catch {}
  console.log('ARTIFACTS', JSON.stringify(arts));
}

server.kill();
await db.end();
console.log('DONE');
