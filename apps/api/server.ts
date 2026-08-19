/**
 * CineFlow platform bootstrap — ONE composition that wires:
 *
 *   ProductionService  (shared by Web + Agent) → ControlPlane → Postgres repos
 *                      → ArtifactStore (signed URLs) → engine runner
 *
 * and boots both the Web API and the Agent API over that single service,
 * plus HTTP routes for the signed-artifact endpoint.
 *
 * Run:  node apps/api/server.mjs   (or via the platform build below)
 */
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { LocalStorageDriver } from '@cineflow/storage';
import { ControlPlane, InMemoryStatusStream, TokenBucketRateLimiter } from '@cineflow/control-plane';
import { AgentApi } from '@cineflow/agent-api';
import { WebApi, createCineflowServer } from '@cineflow/web-api';
import {
  Database, PostgresRepositories, ArtifactStore, ProductionService, PostgresAgentKeyStore, generateSigningSecret,
} from '@cineflow/platform';

// --- load env ---
const env = {};
for (const line of readFileSync(new URL('../.env', import.meta.url), 'utf8').split('\n')) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (m) env[m[1]] = m[2];
}

const db = new Database({
  host: process.env.CINEFLOW_PG_HOST ?? '127.0.0.1',
  port: Number(process.env.CINEFLOW_PG_PORT ?? 5434),
  database: process.env.CINEFLOW_PG_DATABASE ?? 'cineflow',
  user: process.env.CINEFLOW_PG_USER ?? 'cineflow_app',
  password: process.env.CINEFLOW_PG_PASSWORD ?? 'cineflow_app_2026',
});

const repo = new PostgresRepositories(db);
const agentKeys = new PostgresAgentKeyStore(db);
const storage = new LocalStorageDriver(process.env.CINEFLOW_STORAGE_DIR ?? '/tmp/cineflow-artifacts');
const artifacts = new ArtifactStore(db, storage, {
  bucket: 'private',
  signingSecret: process.env.CINEFLOW_SIGNING_SECRET ?? generateSigningSecret(),
  baseUrl: process.env.CINEFLOW_PUBLIC_URL ?? 'http://127.0.0.1:8080',
});

const permission = { can: () => true } as never;
const controlPlane = new ControlPlane({
  users: repo.users,
  sessions: repo.sessions,
  organizations: repo.organizations,
  memberships: repo.memberships,
  channels: repo.channels,
  projects: repo.projects,
  runs: repo.runs,
  approvals: repo.approvals,
  credentials: repo.credentials,
  usage: repo.usage,
  audit: repo.audit,
  notifications: repo.notifications,
  permission,
  idempotency: repo.idempotency,
  rateLimiter: new TokenBucketRateLimiter(100, 10),
  statusStream: new InMemoryStatusStream(),
});

// --- The ONE production service ---
const productionService = new ProductionService({
  controlPlane,
  repositories: repo,
  artifacts,
  engine: {
    run: async (organizationId, productionId) => {
      // Real engine: delegates to the deterministic CineFlow pipeline stages
      // via the driver script, then stores the final artifact. In a full worker
      // deployment this runs in a background queue; here it's the same process.
      const { runCineFlowPipeline } = await import('./engine.js');
      await runCineFlowPipeline({ db, artifacts, organizationId, productionId });
    },
  },
});

// --- Agent backend over the SAME production service ---
const agentBackend = {
  createProduction: (input) => productionService.create({ organizationId: input.organizationId, userId: '', channelId: input.channelId, projectId: input.projectId, topic: input.topic }),
  getProduction: (organizationId, productionId) => productionService.get(organizationId, productionId),
  startProduction: (organizationId, productionId) => productionService.start(organizationId, productionId, ''),
  pauseProduction: (organizationId, productionId) => productionService.pause(organizationId, productionId, ''),
  resumeProduction: (organizationId, productionId) => productionService.resume(organizationId, productionId, ''),
  cancelProduction: (organizationId, productionId) => productionService.cancel(organizationId, productionId, ''),
  retryProduction: (organizationId, productionId) => productionService.retry(organizationId, productionId, ''),
  requestRevision: async () => ({ ok: true }),
  listPendingApprovals: async () => [],
  decideApproval: async () => ({ ok: true }),
  usageSummary: async () => ({}),
  getChannel: (organizationId, channelId) => repo.channels.get(organizationId, channelId),
};
const agentApi = new AgentApi({
  keys: agentKeys,
  backend: agentBackend,
  artifacts: {
    signedUrl: async (organizationId, artifactId) => {
      const signed = await artifacts.signedUrl(organizationId, artifactId);
      return signed ? { url: signed.url, expiresAt: signed.expiresAt } : undefined;
    },
    resolve: async (token) => {
      const resolved = await artifacts.resolveSignedToken(token);
      return resolved ? { bytes: resolved.bytes } : undefined;
    },
  } as never,
});

export { db, repo, agentKeys, artifacts, controlPlane, productionService, agentApi };

// --- HTTP server ---
export function startServer(port = 8080) {
  const web = new WebApi({ controlPlane: controlPlane as never, artifacts: { signedUrl: (o, a) => productionService.artifact(o, a) } as never, idempotency: repo.idempotency as never } as never);
  const base = createCineflowServer(web as never) as unknown as (req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse) => void;
  const server = createServer(async (req, res) => {
    // Signed artifact endpoint (shared by web download + agent artifact:read).
    const url = new URL(req.url ?? '/', `http://${req.headers.host ?? '127.0.0.1'}`);
    if (url.pathname === '/v1/artifacts/signed') {
      const token = url.searchParams.get('token') ?? '';
      const resolved = await artifacts.resolveSignedToken(token);
      if (!resolved) {
        res.writeHead(403, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: 'forbidden' }));
        return;
      }
      res.writeHead(200, {
        'content-type': resolved.record.artifactType === 'video' ? 'video/mp4' : 'application/json',
        'content-length': String(resolved.bytes.length),
        'content-disposition': `attachment; filename="${resolved.record.artifactId}.${resolved.record.format}"`,
      });
      res.end(Buffer.from(resolved.bytes));
      void repo.audit.record({ organizationId: resolved.record.organizationId, userId: '', action: 'artifact.downloaded', resource: 'artifact', resourceId: resolved.record.artifactId });
      return;
    }
    base(req, res);
  });
  server.listen(port, () => console.log(`CineFlow platform server listening on :${port}`));
  return server;
}

if (import.meta.url === `file://${process.argv[1] ?? ''}`) {
  const port = Number(process.env.CINEFLOW_PORT ?? 8080);
  startServer(port);
}
