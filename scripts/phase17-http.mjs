#!/usr/bin/env node
/**
 * Phase 17 HTTP smoke test — exercises the full CineFlow platform HTTP surface:
 * health, agent auth (valid/invalid/cross-tenant), production create/status,
 * artifacts, signed download. Uses CINEFLOW_ENGINE=noop so the deterministic
 * engine reaches VIDEO_READY without real providers (cheap + fast).
 *
 *   node scripts/phase17-http.mjs
 */
import { spawn } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Database, PostgresRepositories, ArtifactStore, PostgresAgentKeyStore, generateAgentKey, generateSigningSecret } from '../packages/platform/dist/index.js';
import { LocalStorageDriver } from '../packages/storage/dist/index.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const PORT = Number(process.env.SMOKE_PORT ?? 8091);
const BASE = `http://127.0.0.1:${PORT}`;
let failures = 0;
const check = (name, ok, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`); if (!ok) failures++; };

const iso = new Date().toISOString();
const stamp = Date.now().toString(36);
const orgA = `http-orgA-${stamp}`;
const orgB = `http-orgB-${stamp}`;
const userA = `http-user-${stamp}`;
const chA = `http-chA-${stamp}`;
const chB = `http-chB-${stamp}`;

// Seed identity + keys.
const db = new Database({ host: '127.0.0.1', port: 5434, database: 'cineflow', user: 'cineflow_app', password: 'cineflow_app_2026' });
const repo = new PostgresRepositories(db);
const agentKeys = new PostgresAgentKeyStore(db);
await repo.users.create({ schemaVersion: '1.0.0', userId: userA, email: `http-${stamp}@t.io`, displayName: 'HTTP', accountStatus: 'ACTIVE', createdAt: iso });
for (const [org, ch] of [[orgA, chA], [orgB, chB]]) {
  await repo.organizations.create({ schemaVersion: '1.0.0', organizationId: org, name: org, ownerUserId: userA, createdAt: iso, status: 'ACTIVE' });
  await repo.memberships.add({ organizationId: org, userId: userA, role: 'OWNER', joinedAt: iso });
  await repo.channels.create({ schemaVersion: '1.0.0', channelId: ch, organizationId: org, name: org, niche: 'documentary', language: 'en', status: 'ACTIVE', createdAt: iso, updatedAt: iso });
}
const kA = generateAgentKey('cf_');
const kB = generateAgentKey('cf_');
await agentKeys.create({ schemaVersion: '1.0.0', keyId: `http-keyA-${stamp}`, organizationId: orgA, label: 'A', keyHash: kA.keyHash, scopes: ['production:create', 'production:read', 'production:control', 'artifact:read', 'channel:read'], status: 'ACTIVE', createdAt: iso });
await agentKeys.create({ schemaVersion: '1.0.0', keyId: `http-keyB-${stamp}`, organizationId: orgB, label: 'B', keyHash: kB.keyHash, scopes: ['production:create', 'production:read', 'artifact:read'], status: 'ACTIVE', createdAt: iso });

// Start the server with the noop engine.
const server = spawn('node', [join(ROOT, 'apps/api/server.mjs')], {
  cwd: ROOT,
  env: {
    ...process.env,
    CINEFLOW_ENGINE: 'noop',
    CINEFLOW_PORT: String(PORT),
    CINEFLOW_SIGNING_SECRET: 'smoke-signing-secret-1234567890',
    CINEFLOW_PG_HOST: '127.0.0.1', CINEFLOW_PG_PORT: '5434', CINEFLOW_PG_DATABASE: 'cineflow',
    CINEFLOW_PG_USER: 'cineflow_app', CINEFLOW_PG_PASSWORD: 'cineflow_app_2026', CINEFLOW_PG_SSL: '',
  },
});
let up = false;
for (let i = 0; i < 40; i++) {
  try { const r = await fetch(`${BASE}/health`); if (r.ok) { up = true; break; } } catch { /* not up yet */ }
  await new Promise((r) => setTimeout(r, 250));
}
check('server starts + health endpoint', up);
if (!up) { console.error('server failed to start'); process.exit(1); }

const authA = { 'content-type': 'application/json', authorization: `Bearer ${kA.rawKey}` };
const authB = { 'content-type': 'application/json', authorization: `Bearer ${kB.rawKey}` };

// ---- Invalid auth ----
let noAuth = 0; try { noAuth = (await fetch(`${BASE}/v1/productions/x`)).status; } catch {}
check('no auth → 401/403', noAuth === 401 || noAuth === 403, `status=${noAuth}`);
let badAuth = 0; try { badAuth = (await fetch(`${BASE}/v1/productions/x`, { headers: { authorization: 'Bearer nope' } })).status; } catch {}
check('bad key → 401', badAuth === 401, `status=${badAuth}`);

// ---- Channel read (valid) ----
let chRes = await fetch(`${BASE}/v1/channels/${chA}`, { headers: authA });
check('valid auth reads channel', chRes.ok, `status=${chRes.status}`);

// ---- Create production (noop engine → VIDEO_READY) ----
let createRes = await fetch(`${BASE}/v1/productions`, {
  method: 'POST', headers: authA,
  body: JSON.stringify({ channelId: chA, projectId: '', topic: 'HTTP Smoke Topic' }),
});
let created = null;
try { created = await createRes.json(); } catch {}
check('POST /v1/productions → 201', createRes.status === 201 && created?.productionId, `status=${createRes.status}`);
const prodId = created?.productionId;

// Start it (noop engine → VIDEO_READY quickly).
const startRes = await fetch(`${BASE}/v1/productions/${prodId}/start`, { method: 'POST', headers: authA });
check('POST start → 200', startRes.status === 200, `status=${startRes.status}`);

// Poll status → VIDEO_READY.
let status = '';
for (let i = 0; i < 60; i++) {
  const s = await fetch(`${BASE}/v1/productions/${prodId}/status`, { headers: authA });
  const j = await s.json();
  status = JSON.stringify(j);
  if (String(status).includes('VIDEO_READY') && !String(status).includes('INTERN')) break;
  await new Promise((r) => setTimeout(r, 300));
}
check('GET status → VIDEO_READY', String(status).includes('VIDEO_READY'), status.slice(0, 90));

// Production info.
let info = await fetch(`${BASE}/v1/productions/${prodId}`, { headers: authA });
let infoJson = null; try { infoJson = await info.json(); } catch {}
check('GET /v1/productions/:id', info.ok && (infoJson?.run?.productionId === prodId || infoJson?.productionId === prodId), `status=${info.status}`);

// Artifacts list.
let arts = await fetch(`${BASE}/v1/productions/${prodId}/artifacts`, { headers: authA });
let artsJson = null; try { artsJson = await arts.json(); } catch {}
const hasVideo = JSON.stringify(artsJson).includes('-video');
check('GET artifacts includes video', arts.ok && hasVideo, `status=${arts.status}`);

// Artifact detail + signed URL.
const artId = `${prodId}-video`;
let artRes = await fetch(`${BASE}/v1/artifacts/${artId}`, { headers: authA });
let artJson = null; try { artJson = await artRes.json(); } catch {}
const signedUrl = artRes.status === 200 && artJson ? artJson.url ?? JSON.stringify(artJson) : null;
check('GET /v1/artifacts/:id → signed URL', Boolean(signedUrl), `status=${artRes.status}`);

// Signed download.
const token = signedUrl ? new URL(signedUrl).searchParams.get('token') : undefined;
const dl = await fetch(`${BASE}/v1/artifacts/signed?token=${encodeURIComponent(token ?? '')}`);
const dlBytes = Buffer.from(await dl.arrayBuffer());
check('signed download returns MP4 bytes', dl.status === 200 && dlBytes.length > 0 && String(dlBytes).includes('NOOP-MP4'), `status=${dl.status} bytes=${dlBytes.length}`);

// Bad signed token → 403.
const badDl = await fetch(`${BASE}/v1/artifacts/signed?token=garbage`);
check('tampered/expired signed token → 403', badDl.status === 403, `status=${badDl.status}`);

// ---- Cross-tenant: orgB reads orgA's production + artifact ----
const xProd = await fetch(`${BASE}/v1/productions/${prodId}`, { headers: authB });
check('cross-tenant production read blocked', xProd.status === 403 || xProd.status === 404, `status=${xProd.status}`);
const xArt = await fetch(`${BASE}/v1/artifacts/${artId}`, { headers: authB });
check('cross-tenant artifact read blocked', xArt.status === 403 || xArt.status === 404, `status=${xArt.status}`);

// 404 route.
const nf = await fetch(`${BASE}/v1/nope`, { headers: authA });
check('unknown route → 404', nf.status === 404, `status=${nf.status}`);

server.kill();
await db.end();
console.log(`\n===== ${failures === 0 ? 'ALL HTTP CHECKS PASSED' : failures + ' HTTP CHECK(S) FAILED'} =====`);
process.exit(failures === 0 ? 0 : 1);
