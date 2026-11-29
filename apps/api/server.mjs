#!/usr/bin/env node
/**
 * CineFlow platform server — Web API + Agent API + signed artifacts over the
 * ONE shared ProductionService and Postgres repositories.
 *
 *   node apps/api/server.mjs  [port]
 */
import { createServer } from 'node:http';
import { readFileSync, mkdirSync } from 'node:fs';
import { LocalStorageDriver } from '../../packages/storage/dist/index.js';
import { PermissionModel } from '../../packages/organizations/dist/index.js';
import { ControlPlane, InMemoryStatusStream, TokenBucketRateLimiter } from '../../packages/control-plane/dist/index.js';
import { AgentApi } from '../../packages/agent-api/dist/index.js';
import { Database, PostgresRepositories, ArtifactStore, ProductionService, PostgresAgentKeyStore, generateSigningSecret } from '../../packages/platform/dist/index.js';
import { runCineFlowPipeline } from '../workers/engine.mjs';

const env = {};
try {
  for (const line of readFileSync(new URL('../../.env', import.meta.url), 'utf8').split('\n')) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m) env[m[1]] = m[2];
  }
} catch { /* optional */ }
// process.env wins (12-factor); .env is the fallback for local convenience so an
// accidentally-present .env CINEFLOW_PG_* (e.g. a Neon production URL) never
// silently redirects this dev server away from the dedicated local Postgres.
const cfg = (k) => process.env[k] ?? env[k];

mkdirSync(cfg('CINEFLOW_STORAGE_DIR') ?? '/tmp/cineflow-artifacts', { recursive: true });

const db = new Database({
  host: cfg('CINEFLOW_PG_HOST') ?? '127.0.0.1',
  port: Number(cfg('CINEFLOW_PG_PORT') ?? 5434),
  database: cfg('CINEFLOW_PG_DATABASE') ?? 'cineflow',
  user: cfg('CINEFLOW_PG_USER') ?? 'cineflow_app',
  password: cfg('CINEFLOW_PG_PASSWORD') ?? 'cineflow_app_2026',
  ssl: cfg('CINEFLOW_PG_SSL') ?? false,
});

const repo = new PostgresRepositories(db);
const agentKeys = new PostgresAgentKeyStore(db);
const storage = new LocalStorageDriver(cfg('CINEFLOW_STORAGE_DIR') ?? '/tmp/cineflow-artifacts');
const artifacts = new ArtifactStore(db, storage, {
  bucket: 'private',
  signingSecret: cfg('CINEFLOW_SIGNING_SECRET') ?? generateSigningSecret(),
  baseUrl: cfg('CINEFLOW_PUBLIC_URL') ?? 'http://127.0.0.1:8080',
});

const permission = new PermissionModel();
const controlPlane = new ControlPlane({
  users: repo.users, sessions: repo.sessions, organizations: repo.organizations,
  memberships: repo.memberships, channels: repo.channels, projects: repo.projects,
  runs: repo.runs, approvals: repo.approvals, credentials: repo.credentials,
  usage: repo.usage, audit: repo.audit, notifications: repo.notifications,
  permission, idempotency: repo.idempotency,
  rateLimiter: new TokenBucketRateLimiter(100, 10), statusStream: new InMemoryStatusStream(),
});

const productionService = new ProductionService({
  controlPlane, repositories: repo, artifacts,
  engine: {
    run: cfg('CINEFLOW_ENGINE') === 'noop'
      // Test seam: deterministic engine that stores a valid video + QA artifact
      // and reaches VIDEO_READY without real providers (HTTP smoke tests).
      ? async (organizationId, productionId) => {
          const bytes = new TextEncoder().encode(`NOOP-MP4:${productionId}`);
          await artifacts.save({ organizationId, productionId, artifactId: `${productionId}-video`, artifactType: 'video', format: 'mp4', bytes, contentType: 'video/mp4', durationMs: 65425, resolution: '1920x1080' });
          await artifacts.save({ organizationId, productionId, artifactId: `${productionId}-qa`, artifactType: 'qa_report', format: 'json', bytes: new TextEncoder().encode(JSON.stringify({ report: { approval: 'APPROVED', scores: { overall: 8 } } })), contentType: 'application/json' });
          await repo.runs.markVideoReady(organizationId, productionId);
          await repo.events.record({ organizationId, productionId, event: 'video.ready', stage: 'final' });
        }
      : (organizationId, productionId) => runCineFlowPipeline({ db, repositories: repo, artifacts, organizationId, productionId }),
  },
});

const agentBackend = {
  createProduction: (input) => productionService.create({ organizationId: input.organizationId, userId: '', channelId: input.channelId, projectId: input.projectId, topic: input.topic }),
  getProduction: async (o, p) => ({ run: await productionService.get(o, p) }),
  startProduction: (o, p) => productionService.start(o, p, ''),
  pauseProduction: (o, p) => productionService.pause(o, p, ''),
  resumeProduction: (o, p) => productionService.resume(o, p, ''),
  cancelProduction: (o, p) => productionService.cancel(o, p, ''),
  retryProduction: (o, p) => productionService.retry(o, p, ''),
  requestRevision: async () => ({ ok: true }),
  listPendingApprovals: async () => [],
  decideApproval: async () => ({ ok: true }),
  usageSummary: async () => ({}),
  getChannel: (o, c) => repo.channels.get(o, c),
};
const agentApi = new AgentApi({
  keys: agentKeys,
  backend: agentBackend,
  artifacts: {
    get: (o, a) => artifacts.get(o, a),
    listForProduction: (o, p) => artifacts.listForProduction(o, p),
    signDownloadUrl: (o, a, ttl) => artifacts.signedUrl(o, a, ttl),
    resolveSignedToken: (o, a, token) => artifacts.resolveSignedToken(token),
    store: async () => undefined,
    read: async () => undefined,
    updateValidation: async () => undefined,
  },
});

const json = (res, code, obj) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); };

// Extract Bearer token; authenticate → ctx (throws on invalid/revoked/expired).
async function requireAuth(req, res) {
  const h = req.headers.authorization ?? '';
  if (!h.startsWith('Bearer ')) { json(res, 401, { error: 'unauthorized' }); return null; }
  try {
    const rawKey = h.slice('Bearer '.length).trim();
    if (!rawKey) { json(res, 401, { error: 'unauthorized' }); return null; }
    return await agentApi.authenticate(rawKey);
  } catch (e) {
    json(res, 401, { error: 'unauthorized', detail: e instanceof Error ? e.message : 'bad key' });
    return null;
  }
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', `http://${req.headers.host ?? '127.0.0.1'}`);
  const path = url.pathname;
  try {
    // ---- Health ----
    if (path === '/health') { json(res, 200, { ok: true }); return; }

    // ---- Signed artifact download (no auth; token carries authorization) ----
    if (path === '/v1/artifacts/signed') {
      const token = url.searchParams.get('token') ?? '';
      const resolved = await artifacts.resolveSignedToken(token);
      if (!resolved) { json(res, 403, { error: 'forbidden' }); return; }
      const ct = resolved.record.artifactType === 'video' ? 'video/mp4' : 'application/json';
      res.writeHead(200, {
        'content-type': ct,
        'content-length': String(resolved.bytes.length),
        'content-disposition': `attachment; filename="${resolved.record.artifactId}.${resolved.record.format}"`,
        'x-artifact-org': resolved.record.organizationId,
      });
      res.end(Buffer.from(resolved.bytes));
      return;
    }

    // ---- Agent-authenticated routes ----
    const m = path.match(/^\/v1\/productions$/);
    const mId = path.match(/^\/v1\/productions\/([^/]+)$/);
    const mIdStatus = path.match(/^\/v1\/productions\/([^/]+)\/status$/);
    const mIdArtifacts = path.match(/^\/v1\/productions\/([^/]+)\/artifacts$/);
    const mIdStart = path.match(/^\/v1\/productions\/([^/]+)\/start$/);
    const mArt = path.match(/^\/v1\/artifacts\/([^/]+)$/);
    const mChannel = path.match(/^\/v1\/channels\/([^/]+)$/);
    const mIdCancel = path.match(/^\/v1\/productions\/([^/]+)\/cancel$/);

    if (m && req.method === 'POST') {
      const ctx = await requireAuth(req, res); if (!ctx) return;
      let body = {};
      try { body = JSON.parse(await readBody(req)); } catch { /* empty */ }
      const created = await agentApi.createProduction(ctx, {
        channelId: body.channelId, projectId: body.projectId, topic: body.topic,
      });
      json(res, 201, created);
      return;
    }
    if (mIdStart && req.method === 'POST') {
      const ctx = await requireAuth(req, res); if (!ctx) return;
      json(res, 200, await agentApi.startProduction(ctx, mIdStart[1]));
      return;
    }
    if (mIdCancel && req.method === 'POST') {
      const ctx = await requireAuth(req, res); if (!ctx) return;
      json(res, 200, await agentApi.cancelProduction(ctx, mIdCancel[1]));
      return;
    }
    if (mIdStatus) {
      const ctx = await requireAuth(req, res); if (!ctx) return;
      json(res, 200, await agentApi.getProductionStatus(ctx, mIdStatus[1]));
      return;
    }
    if (mIdArtifacts) {
      const ctx = await requireAuth(req, res); if (!ctx) return;
      json(res, 200, await agentApi.getProductionArtifacts(ctx, mIdArtifacts[1]));
      return;
    }
    if (mId) {
      const ctx = await requireAuth(req, res); if (!ctx) return;
      json(res, 200, await agentApi.getProduction(ctx, mId[1]));
      return;
    }
    if (mArt) {
      const ctx = await requireAuth(req, res); if (!ctx) return;
      const result = await agentApi.getArtifactUrl(ctx, mArt[1]);
      json(res, 200, result);
      return;
    }
    if (mChannel) {
      const ctx = await requireAuth(req, res); if (!ctx) return;
      json(res, 200, await agentApi.getChannel(ctx, mChannel[1]));
      return;
    }

    json(res, 404, { error: 'route not found' });
  } catch (e) {
    const code = (e && e.code === 'NO_SCOPE') ? 403 : (e && e.code === 'NOT_FOUND') ? 404 : 500;
    json(res, code, { error: e instanceof Error ? e.message : 'server error', code: e?.code ?? 'INTERNAL' });
  }
});

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

const port = Number(process.env.CINEFLOW_PORT ?? env.CINEFLOW_PORT ?? process.env.PORT ?? env.PORT ?? 8080);
if (Number.isNaN(port)) throw new Error('invalid CINEFLOW_PORT');
server.listen(port, () => console.log(`CineFlow platform server :${port}`));
