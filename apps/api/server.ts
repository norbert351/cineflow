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
import { fileURLToPath } from 'node:url';
import { LocalStorageDriver } from '@cineflow/storage';
import { PermissionModel } from '@cineflow/organizations';
import { ControlPlane, InMemoryStatusStream, TokenBucketRateLimiter } from '@cineflow/control-plane';
import { AgentApi, createAgentRoutes } from '@cineflow/agent-api';
import { WebApi, createCineflowServer } from '@cineflow/web-api';
import {
  Database, PostgresRepositories, ArtifactStore, ProductionService, PostgresAgentKeyStore, generateSigningSecret,
} from '@cineflow/platform';

// --- load env ---
const env: Record<string, string> = {};
try {
  for (const line of readFileSync(new URL('../../.env', import.meta.url), 'utf8').split('\n')) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m) env[m[1]] = m[2];
  }
} catch { /* optional */ }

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

const permission = new PermissionModel();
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
      const engineModPath = '../workers/engine.mjs';
      const { runCineFlowPipeline } = await import(engineModPath) as {
        runCineFlowPipeline: (args: {
          db: Database;
          repositories: PostgresRepositories;
          artifacts: ArtifactStore;
          organizationId: string;
          productionId: string;
        }) => Promise<unknown>;
      };
      await runCineFlowPipeline({ db, repositories: repo, artifacts, organizationId, productionId });
    },
  },
});

// --- Agent backend over the SAME production service ---
const agentBackend = {
  createProduction: (input: { organizationId: string; channelId: string; projectId: string; topic: string }) =>
    productionService.create({ organizationId: input.organizationId, userId: '', channelId: input.channelId, projectId: input.projectId, topic: input.topic }),
  getProduction: async (organizationId: string, productionId: string) => ({ run: await productionService.get(organizationId, productionId) }),
  startProduction: (organizationId: string, productionId: string) => productionService.start(organizationId, productionId, ''),
  pauseProduction: (organizationId: string, productionId: string) => productionService.pause(organizationId, productionId, ''),
  resumeProduction: (organizationId: string, productionId: string) => productionService.resume(organizationId, productionId, ''),
  cancelProduction: (organizationId: string, productionId: string) => productionService.cancel(organizationId, productionId, ''),
  retryProduction: (organizationId: string, productionId: string) => productionService.retry(organizationId, productionId, ''),
  requestRevision: async () => ({ ok: true }),
  listPendingApprovals: async () => [],
  decideApproval: async () => ({ ok: true }),
  usageSummary: async () => ({}),
  getChannel: (organizationId: string, channelId: string) => repo.channels.get(organizationId, channelId),
};
const artifactStorageAdapter = {
  get: (o: string, a: string) => artifacts.get(o, a),
  listForProduction: (o: string, p: string) => artifacts.listForProduction(o, p),
  signDownloadUrl: (o: string, a: string, ttl?: number) => artifacts.signedUrl(o, a, ttl),
  resolveSignedToken: (_o: string, _a: string, token: string) => artifacts.resolveSignedToken(token),
  store: async () => undefined,
  read: async (o: string, a: string) => {
    const record = await artifacts.get(o, a);
    const bytes = await artifacts.readBytes(o, a);
    if (!record || !bytes) throw new Error(`artifact ${a} not found`);
    return { record, bytes };
  },
  updateValidation: async (o: string, a: string) => {
    const record = await artifacts.get(o, a);
    if (!record) throw new Error(`artifact ${a} not found`);
    return record;
  },
};
const agentApi = new AgentApi({
  keys: agentKeys,
  backend: agentBackend as never,
  artifacts: artifactStorageAdapter as never,
});

export { db, repo, agentKeys, artifacts, controlPlane, productionService, agentApi };

// --- HTTP server ---
export function startServer(port = 8080) {
  const webSessions = {
    issue: async (userId: string) => {
      const issued = await repo.sessions.issue(userId);
      return issued.token;
    },
    validate: async (token: string) => {
      const user = await repo.sessions.validate(token);
      if (!user) return undefined;
      return { userId: user.userId, organizationId: 'default' };
    },
  };
  const web = new WebApi({
    sessions: webSessions,
    backend: agentBackend as never,
    artifacts: artifactStorageAdapter as never,
  });
  const agentRoutes = createAgentRoutes(agentApi);
  const staticDir = fileURLToPath(new URL('../../packages/web-ui/dist/public', import.meta.url));
  const base = createCineflowServer(web, agentRoutes, staticDir) as unknown as (req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse) => void;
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
