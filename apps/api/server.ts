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
import { HiggsfieldProvider } from '@cineflow/providers';
import { ImageGenerationService, ImageGenerationWorker, InMemoryImageGenerationStore } from '@cineflow/media-generation';
import { ContinuityProfileService, InMemoryProfileStore } from '@cineflow/continuity';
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
// --- Creative Studio services (local in-memory draft stores; PostgreSQL activation is deferred to VPS deployment) ---
const imageJobStore = new InMemoryImageGenerationStore();
const profileService = new ContinuityProfileService(new InMemoryProfileStore());
const higgsfieldKey = process.env.HIGGSFIELD_API_KEY ?? env.HIGGSFIELD_API_KEY;
const higgsfield = higgsfieldKey ? new HiggsfieldProvider({
  apiKey: higgsfieldKey,
  baseUrl: process.env.HIGGSFIELD_BASE_URL ?? env.HIGGSFIELD_BASE_URL,
  imageModel: process.env.HIGGSFIELD_IMAGE_MODEL ?? env.HIGGSFIELD_IMAGE_MODEL,
  imageEditModel: process.env.HIGGSFIELD_IMAGE_EDIT_MODEL ?? env.HIGGSFIELD_IMAGE_EDIT_MODEL,
  imageResolution: (process.env.HIGGSFIELD_IMAGE_RESOLUTION ?? env.HIGGSFIELD_IMAGE_RESOLUTION ?? '1k') as '1k' | '1.5k' | '2k',
}) : undefined;
let imageWorker: ImageGenerationWorker;
const imageQueue = {
  enqueue: async (jobId: string, organizationId: string) => {
    setTimeout(() => {
      void imageWorker.process(organizationId, jobId).catch((error) => console.error('image worker failed', error));
    }, 0);
  },
};
const imageProviders = {
  get: (id: string) => {
    if (id !== 'higgsfield' || !higgsfield) throw new Error('Higgsfield is not configured. Add HIGGSFIELD_API_KEY on the server.');
    return higgsfield;
  },
};
imageWorker = new ImageGenerationWorker(imageJobStore, imageProviders);
const imageGeneration = new ImageGenerationService(imageJobStore, imageQueue, {
  estimate: (_provider, model, request) => {
    if (!model.startsWith('bytedance/seedream/v5.0/pro/')) throw new Error('unsupported image model');
    const resolution = request.resolution ?? '1k';
    return resolution === '2k' ? 0.108 : 0.054;
  },
  authorize: async (organizationId, estimate, max) => {
    if (estimate > max) throw new Error('image estimate exceeds request budget');
    await repo.usage.enforce(organizationId, 'AI_CALLS', 1);
  },
});
const studioDocuments = new Map<string, { documentType: string; content: unknown; version: number; updatedAt: string }>();
const studioBackend = {
  handle: async ({ organizationId, userId, action, payload }: { organizationId: string; userId: string; action: string; payload: unknown }) => {
    const input = (payload && typeof payload === 'object' ? payload : {}) as Record<string, unknown>;
    const projectId = String(input.projectId ?? 'default');
    if (action === 'images' && input.idempotencyKey) {
      if (!higgsfield) throw new Error('Higgsfield is not configured. Add HIGGSFIELD_API_KEY to the server environment.');
      const result = await imageGeneration.create({
        organizationId, projectId, createdBy: userId,
        idempotencyKey: String(input.idempotencyKey),
        provider: String(input.provider ?? 'higgsfield'),
        model: String(input.model ?? 'bytedance/seedream/v5.0/pro/text-to-image'),
        request: input.request as { prompt: string; aspectRatio?: 'landscape' | 'portrait' | 'square'; resolution?: string; negativePrompt?: string; referenceImageUrls?: string[] },
        maxCostUsd: Number(input.maxCostUsd ?? 0.1),
      });
      if (!result.replayed) {
        await repo.usage.record({
          schemaVersion: '1.0.0',
          eventId: 'usage_' + result.job.jobId,
          organizationId,
          provider: 'higgsfield',
          operation: 'AI_GENERATION',
          units: 1,
          costKind: 'ESTIMATED',
          estimatedCostUsd: result.job.estimatedCostUsd,
          timestamp: new Date().toISOString(),
          metadata: { jobId: result.job.jobId, model: result.job.model, mode: 'image' },
        });
      }
      return { job: result.job, replayed: result.replayed };
    }
    const cancelImage = action.match(/^images\/([^/]+)\/cancel$/);
    if (cancelImage) return { job: await imageGeneration.cancel(organizationId, cancelImage[1]!) };
    const imageMatch = action.match(/^images\/([^/]+)$/);
    if (imageMatch) return { job: await imageGeneration.get(organizationId, imageMatch[1]!) };
    if (action === 'images') return { jobs: await imageGeneration.list(organizationId, projectId) };
    if (action === 'characters' && input.name) {
      return { profile: await profileService.createCharacter({
        organizationId, projectId, name: String(input.name), description: String(input.description ?? ''),
        canonicalTraits: (input.canonicalTraits ?? {}) as Record<string, string | number | boolean | string[]>,
        referenceAssetIds: Array.isArray(input.referenceAssetIds) ? input.referenceAssetIds.map(String) : [],
      }) };
    }
    if (action === 'characters/update') return { profile: await profileService.update(organizationId, String(input.id), Number(input.expectedVersion), input.patch as never) };\n    if (action === 'characters/archive') return { profile: await profileService.archive(organizationId, String(input.id)) };\n    if (action === 'characters') return { profiles: await profileService.listCharacters(organizationId, projectId) };
    if (action === 'environments' && input.name) {
      return { profile: await profileService.createEnvironment({
        organizationId, projectId, name: String(input.name), description: String(input.description ?? ''),
        canonicalTraits: (input.canonicalTraits ?? {}) as Record<string, string | number | boolean | string[]>,
        referenceAssetIds: Array.isArray(input.referenceAssetIds) ? input.referenceAssetIds.map(String) : [],
      }) };
    }
    if (action === 'environments/update') return { profile: await profileService.update(organizationId, String(input.id), Number(input.expectedVersion), input.patch as never) };\n    if (action === 'environments/archive') return { profile: await profileService.archive(organizationId, String(input.id)) };\n    if (action === 'environments') return { profiles: await profileService.listEnvironments(organizationId, projectId) };
    if (action === 'documents/storyboard' || action === 'documents/timeline') {
      const type = action.endsWith('storyboard') ? 'storyboard' : 'timeline';
      const key = organizationId + ':' + projectId + ':' + type;
      if (input.content !== undefined) {
        const previous = studioDocuments.get(key);
        const record = { documentType: type, content: input.content, version: (previous?.version ?? 0) + 1, updatedAt: new Date().toISOString() };
        studioDocuments.set(key, record);
        return { document: record };
      }
      return { document: studioDocuments.get(key) ?? { documentType: type, content: null, version: 0 } };
    }
    throw new Error('unknown Creative Studio action: ' + action);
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
    studio: studioBackend,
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
