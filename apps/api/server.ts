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
import { Queue } from 'bullmq';
import { timingSafeEqual } from 'node:crypto';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';

import { FalProvider, BytePlusProvider, DeepSeekProvider, FirecrawlProvider, SearxngProvider, ProviderRegistry, type VideoGenProvider } from '@cineflow/providers';
import { searchLocalSoundEffects, importLocalSoundEffect } from './sound-library.mjs';
import { ImageGenerationService, ImageGenerationWorker, VideoGenerationService, type ImageGenerationStore, type VideoGenerationStore } from '@cineflow/media-generation';
import { PostgresImageGenerationStore, PostgresVideoGenerationStore } from '../workers/generation-stores.mjs';
import { ContinuityProfileService, type ContinuityProfile, type ProfileKind, type ProfileStore } from '@cineflow/continuity';
import { LocalStorageDriver } from '@cineflow/storage';
import { PermissionModel } from '@cineflow/organizations';
import { ControlPlane, InMemoryStatusStream, TokenBucketRateLimiter } from '@cineflow/control-plane';
import { AgentApi, createAgentRoutes } from '@cineflow/agent-api';
import { WebApi, createCineflowServer } from '@cineflow/web-api';
import {
  Database, PostgresRepositories, ArtifactStore, ProjectAssetStore, ProductionService, PostgresAgentKeyStore, PostgresChannelIntelligenceRepository, generateSigningSecret,
} from '@cineflow/platform';
import { YouTubeDataApi, nicheCandidateSchema, buildYoutubeMarketIntelligence, analyzeOutliers, type YouTubeMarketSnapshot, type ThumbnailObservation, type YouTubeComment } from '@cineflow/research';

// --- load env ---
const env: Record<string, string> = {};
try {
  for (const line of readFileSync(new URL('../../.env', import.meta.url), 'utf8').split('
')) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m) env[m[1]] = m[2];
  }
} catch { /* optional */ }

const productionMode = process.env.NODE_ENV === 'production';
function requiredProductionEnv(name: string): string {
  const value = process.env[name] ?? env[name];
  if (productionMode && !value) throw new Error(`${name} must be configured in production`);
  return value ?? '';
}

const databaseUrlValue = process.env.DATABASE_URL ?? env.DATABASE_URL;
const databaseUrl = databaseUrlValue ? new URL(databaseUrlValue) : undefined;
if (databaseUrl && !['postgres:', 'postgresql:'].includes(databaseUrl.protocol)) {
  throw new Error('DATABASE_URL must use postgres:// or postgresql://');
}
function pgSetting(name: string, fromUrl: string | undefined, fallback: string): string {
  const value = process.env[name] ?? env[name] ?? fromUrl ?? (productionMode ? requiredProductionEnv(name) : fallback);
  return value;
}
const pgSslMode = process.env.CINEFLOW_PG_SSL ?? env.CINEFLOW_PG_SSL ?? databaseUrl?.searchParams.get('sslmode');
const db = new Database({
  host: pgSetting('CINEFLOW_PG_HOST', databaseUrl?.hostname, '127.0.0.1'),
  port: Number(pgSetting('CINEFLOW_PG_PORT', databaseUrl?.port || undefined, '5432')),
  database: pgSetting('CINEFLOW_PG_DATABASE', databaseUrl?.pathname.slice(1) ? decodeURIComponent(databaseUrl.pathname.slice(1)) : undefined, 'cineflow'),
  user: pgSetting('CINEFLOW_PG_USER', databaseUrl?.username ? decodeURIComponent(databaseUrl.username) : undefined, 'cineflow'),
  password: pgSetting('CINEFLOW_PG_PASSWORD', databaseUrl?.password ? decodeURIComponent(databaseUrl.password) : undefined, productionMode ? requiredProductionEnv('CINEFLOW_PG_PASSWORD') : 'cineflow'),
  max: Math.max(1, Math.min(4, Number(process.env.CINEFLOW_PG_POOL_MAX ?? env.CINEFLOW_PG_POOL_MAX ?? 2))),
  ssl: pgSslMode === 'true' || ['require', 'verify-ca', 'verify-full'].includes(pgSslMode ?? '') ? 'require' : undefined,
});

const repo = new PostgresRepositories(db);
const channelIntelligence = new PostgresChannelIntelligenceRepository(db);
const youtubeApiKey = process.env.YOUTUBE_DATA_API_KEY ?? env.YOUTUBE_DATA_API_KEY ?? '';
const youtubeData = youtubeApiKey ? new YouTubeDataApi({ apiKey: youtubeApiKey, dailyBudget: Number(process.env.YOUTUBE_DATA_API_DAILY_QUOTA_BUDGET ?? env.YOUTUBE_DATA_API_DAILY_QUOTA_BUDGET ?? 10_000) }) : undefined;
const agentKeys = new PostgresAgentKeyStore(db);
const storage = new LocalStorageDriver(process.env.CINEFLOW_STORAGE_DIR ?? env.CINEFLOW_STORAGE_DIR ?? './var/artifacts');
const projectAssets = new ProjectAssetStore(db, storage, { allowedHosts: (process.env.CINEFLOW_ASSET_SOURCE_HOSTS ?? env.CINEFLOW_ASSET_SOURCE_HOSTS ?? 'fal.media,volces.com,bytepluses.com').split(',').map((host) => host.trim()).filter(Boolean) });
const artifacts = new ArtifactStore(db, storage, {
  bucket: 'private',
  signingSecret: productionMode ? requiredProductionEnv('CINEFLOW_SIGNING_SECRET') : process.env.CINEFLOW_SIGNING_SECRET ?? env.CINEFLOW_SIGNING_SECRET ?? generateSigningSecret(),
  baseUrl: process.env.CINEFLOW_PUBLIC_URL ?? env.CINEFLOW_PUBLIC_URL ?? 'http://127.0.0.1:8080',
});
const redisUrl = process.env.REDIS_URL ?? env.REDIS_URL;
function redisConnectionFromUrl(value: string) {
  const url = new URL(value);
  if (url.protocol !== 'redis:' && url.protocol !== 'rediss:') throw new Error('REDIS_URL must use redis:// or rediss://');
  const database = url.pathname.length > 1 ? Number(url.pathname.slice(1)) : 0;
  if (!Number.isInteger(database) || database < 0) throw new Error('REDIS_URL database path must be a non-negative integer');
  return {
    host: url.hostname,
    port: Number(url.port || 6379),
    ...(url.username ? { username: decodeURIComponent(url.username) } : {}),
    ...(url.password ? { password: decodeURIComponent(url.password) } : {}),
    db: database,
    ...(url.protocol === 'rediss:' ? { tls: {} } : {}),
    maxRetriesPerRequest: null,
  };
}
const productionQueueConnection = redisUrl ? redisConnectionFromUrl(redisUrl) : undefined;
if (process.env.NODE_ENV === 'production' && !productionQueueConnection) {
  throw new Error('REDIS_URL is required in production. API processes must enqueue work for the dedicated worker.');
}
const productionQueue = productionQueueConnection
  ? new Queue('cineflow-production', { connection: productionQueueConnection })
  : undefined;
const imageQueueTransport = productionQueueConnection
  ? new Queue('cineflow-image-generation', { connection: productionQueueConnection })
  : undefined;
async function executeProductionPipeline(organizationId: string, productionId: string, revisionRequest?: { reason: string; sceneIds?: string[] }) {
  const engineModPath = '../workers/engine.mjs';
  const { runCineFlowPipeline } = await import(engineModPath) as {
    runCineFlowPipeline: (args: {
      db: Database;
      repositories: PostgresRepositories;
      artifacts: ArtifactStore;
      organizationId: string;
      productionId: string;
      revisionRequest?: { reason: string; sceneIds?: string[] };
    }) => Promise<unknown>;
  };
  await runCineFlowPipeline({ db, repositories: repo, artifacts, organizationId, productionId, revisionRequest });
}
// Queue consumption runs in apps/workers/production-worker.ts, never in the API process.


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
    run: async (organizationId, productionId, options) => {
      if (productionQueue) {
        await productionQueue.add('run-production', { organizationId, productionId, revisionRequest: options?.revisionRequest }, {
          jobId: `production-${productionId}-${crypto.randomUUID()}`,
          attempts: 3,
          backoff: { type: 'exponential', delay: 2_000 },
          removeOnComplete: { age: 3_600, count: 100 },
          removeOnFail: { age: 7 * 86_400, count: 1_000 },
        });
        return;
      }
      await executeProductionPipeline(organizationId, productionId, options?.revisionRequest);
    },
  },
});

// --- Agent backend over the SAME production service ---
async function requireApprovedChannelStrategy(organizationId: string, userId: string, channelId: string) {
  const active = await channelIntelligence.getActiveStrategy(organizationId, userId, channelId);
  if (!active) throw new Error('This channel has no approved niche strategy. Complete channel research and explicitly approve a niche before researching topics or creating production.');
  return active;
}

async function requireApprovedProjectStrategy(organizationId: string, userId: string, projectId: string) {
  const projectRecord = await repo.projects.get(organizationId, projectId);
  if (!projectRecord) throw new Error('Project not found in this organization.');
  return requireApprovedChannelStrategy(organizationId, userId, projectRecord.channelId);
}

const agentBackend = {
  createProduction: async (input: { organizationId: string; channelId: string; projectId: string; topic: string; workflow: string }) => {
    await requireApprovedChannelStrategy(input.organizationId, 'production-api', input.channelId);
    return productionService.create({ organizationId: input.organizationId, userId: '', channelId: input.channelId, projectId: input.projectId, topic: input.topic, workflow: input.workflow });
  },
  getProduction: async (organizationId: string, productionId: string) => ({ run: await productionService.get(organizationId, productionId) }),
  startProduction: (organizationId: string, productionId: string) => productionService.start(organizationId, productionId, ''),
  pauseProduction: (organizationId: string, productionId: string) => productionService.pause(organizationId, productionId, ''),
  resumeProduction: (organizationId: string, productionId: string) => productionService.resume(organizationId, productionId, ''),
  cancelProduction: (organizationId: string, productionId: string) => productionService.cancel(organizationId, productionId, ''),
  retryProduction: (organizationId: string, productionId: string) => productionService.retry(organizationId, productionId, ''),
  requestRevision: async (organizationId: string, productionId: string, reason: string, sceneIds: string[] = []) => {
    return productionService.revise(organizationId, productionId, 'agent-api', reason, sceneIds);
  },
  listPendingApprovals: async (organizationId: string) => {
    const approvals = await repo.approvals.listPending(organizationId);
    return approvals.map((approval) => ({
      approvalId: approval.approvalId,
      productionId: approval.productionId,
      action: approval.action,
    }));
  },
  decideApproval: async (organizationId: string, approvalId: string, decision: 'APPROVED' | 'REJECTED' | 'REVISION_REQUESTED') => {
    const approvals = await repo.approvals.listPending(organizationId);
    const approval = approvals.find((entry) => entry.approvalId === approvalId);
    if (!approval) throw new Error(`pending approval ${approvalId} not found in this organization`);
    const before = await productionService.get(organizationId, approval.productionId);
    const nextStatus = decision !== 'APPROVED' ? 'REVISION_REQUIRED' : approval.action === 'PRODUCTION_CONTINUE' ? 'VIDEO_READY' : 'APPROVED';
    const decided = await repo.approvals.decide(
      organizationId, approvalId, decision, 'agent-api', undefined,
      approval.previousStatus ?? before.status, nextStatus,
    );
    const run = await repo.runs.decideApproval(organizationId, approval.productionId, decision, nextStatus);
    await repo.audit.record({
      organizationId, userId: 'agent-api',
      action: decision === 'APPROVED' ? 'production.approved' : 'production.revision_required',
      resource: 'production', resourceId: approval.productionId,
      previousState: { status: before.status, approvalStatus: approval.status },
      newState: { status: run.status, approvalId, decision },
    });
    return { approval: decided, run };
  },
  usageSummary: async (organizationId: string) => {
    const events = await repo.usage.list(organizationId);
    const [productions, aiCalls] = await Promise.all([
      repo.usage.quota(organizationId, 'PRODUCTIONS'),
      repo.usage.quota(organizationId, 'AI_CALLS'),
    ]);
    const estimatedCostUsd = events.reduce((sum, event) => sum + (event.estimatedCostUsd ?? 0), 0);
    return {
      organizationId,
      totals: {
        events: events.length,
        units: events.reduce((sum, event) => sum + (event.units ?? 0), 0),
        estimatedCostUsd,
      },
      quotas: { PRODUCTIONS: productions, AI_CALLS: aiCalls },
      recentEvents: events.slice(0, 50),
    };
  },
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
// --- Creative Studio continuity profiles use tenant-scoped PostgreSQL storage. ---
interface ProfileRow {
  id: string;
  organization_id: string;
  project_id: string;
  kind: ProfileKind;
  name: string;
  description: string;
  canonical_traits: ContinuityProfile['canonicalTraits'];
  reference_asset_ids: string[];
  version: number;
  created_at: Date | string;
  updated_at: Date | string;
  archived_at: Date | string | null;
}

function profileFromRow(row: ProfileRow): ContinuityProfile {
  return {
    id: row.id,
    organizationId: row.organization_id,
    projectId: row.project_id,
    kind: row.kind,
    name: row.name,
    description: row.description,
    canonicalTraits: row.canonical_traits ?? {},
    referenceAssetIds: row.reference_asset_ids ?? [],
    version: row.version,
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
    ...(row.archived_at ? { archivedAt: new Date(row.archived_at).toISOString() } : {}),
  };
}

class PostgresProfileStore implements ProfileStore {
  async create(profile: ContinuityProfile) {
    const result = await db.tx({ organizationId: profile.organizationId }, async (q) => {
      if (profile.kind === 'character') {
        return q<ProfileRow[]>`
          INSERT INTO saas.character_profiles
            (character_id, organization_id, project_id, name, description, canonical_traits, reference_asset_ids, version, created_at, updated_at)
          VALUES
            (${profile.id}, ${profile.organizationId}, ${profile.projectId}, ${profile.name}, ${profile.description},
             ${JSON.stringify(profile.canonicalTraits)}::jsonb, ${JSON.stringify(profile.referenceAssetIds)}::jsonb,
             ${profile.version}, ${profile.createdAt}, ${profile.updatedAt})
          RETURNING character_id AS id, organization_id, project_id, 'character'::text AS kind, name, description,
            canonical_traits, reference_asset_ids, version, created_at, updated_at, archived_at
        `;
      }
      return q<ProfileRow[]>`
        INSERT INTO saas.environment_profiles
          (environment_id, organization_id, project_id, name, description, canonical_traits, reference_asset_ids, version, created_at, updated_at)
        VALUES
          (${profile.id}, ${profile.organizationId}, ${profile.projectId}, ${profile.name}, ${profile.description},
           ${JSON.stringify(profile.canonicalTraits)}::jsonb, ${JSON.stringify(profile.referenceAssetIds)}::jsonb,
           ${profile.version}, ${profile.createdAt}, ${profile.updatedAt})
        RETURNING environment_id AS id, organization_id, project_id, 'environment'::text AS kind, name, description,
          canonical_traits, reference_asset_ids, version, created_at, updated_at, archived_at
      `;
    });
    return profileFromRow(result[0]!);
  }

  async get(organizationId: string, id: string) {
    const rows = await db.tx({ organizationId }, (q) => q<ProfileRow[]>`
      SELECT character_id AS id, organization_id, project_id, 'character'::text AS kind, name, description,
        canonical_traits, reference_asset_ids, version, created_at, updated_at, archived_at
      FROM saas.character_profiles WHERE organization_id = ${organizationId} AND character_id = ${id}
      UNION ALL
      SELECT environment_id AS id, organization_id, project_id, 'environment'::text AS kind, name, description,
        canonical_traits, reference_asset_ids, version, created_at, updated_at, archived_at
      FROM saas.environment_profiles WHERE organization_id = ${organizationId} AND environment_id = ${id}
      LIMIT 1
    `);
    return rows[0] ? profileFromRow(rows[0]) : undefined;
  }

  async list(organizationId: string, projectId: string, kind?: ProfileKind) {
    const rows = await db.tx({ organizationId }, (q) => q<ProfileRow[]>`
      SELECT * FROM (
        SELECT character_id AS id, organization_id, project_id, 'character'::text AS kind, name, description,
          canonical_traits, reference_asset_ids, version, created_at, updated_at, archived_at
        FROM saas.character_profiles
        UNION ALL
        SELECT environment_id AS id, organization_id, project_id, 'environment'::text AS kind, name, description,
          canonical_traits, reference_asset_ids, version, created_at, updated_at, archived_at
        FROM saas.environment_profiles
      ) profiles
      WHERE organization_id = ${organizationId} AND project_id = ${projectId}
        AND archived_at IS NULL AND (${kind ?? null}::text IS NULL OR kind = ${kind ?? null})
      ORDER BY name
    `);
    return rows.map(profileFromRow);
  }

  async update(organizationId: string, id: string, expectedVersion: number, patch: Parameters<ProfileStore['update']>[3]) {
    const current = await this.get(organizationId, id);
    if (!current) throw new Error('profile not found');
    if (current.version !== expectedVersion) throw new Error('profile version conflict');
    if (current.archivedAt) throw new Error('archived profile cannot be changed');

    const rows = await db.tx({ organizationId }, async (q) => {
      const values = [
        patch.name ?? null,
        patch.description ?? null,
        patch.canonicalTraits ? JSON.stringify(patch.canonicalTraits) : null,
        patch.referenceAssetIds ? JSON.stringify(patch.referenceAssetIds) : null,
      ];
      if (current.kind === 'character') {
        return q<ProfileRow[]>`
          UPDATE saas.character_profiles SET
            name = COALESCE(${values[0]}, name),
            description = COALESCE(${values[1]}, description),
            canonical_traits = COALESCE(${values[2]}::jsonb, canonical_traits),
            reference_asset_ids = COALESCE(${values[3]}::jsonb, reference_asset_ids),
            version = version + 1, updated_at = now()
          WHERE organization_id = ${organizationId} AND character_id = ${id}
            AND version = ${expectedVersion} AND archived_at IS NULL
          RETURNING character_id AS id, organization_id, project_id, 'character'::text AS kind, name, description,
            canonical_traits, reference_asset_ids, version, created_at, updated_at, archived_at
        `;
      }
      return q<ProfileRow[]>`
        UPDATE saas.environment_profiles SET
          name = COALESCE(${values[0]}, name),
          description = COALESCE(${values[1]}, description),
          canonical_traits = COALESCE(${values[2]}::jsonb, canonical_traits),
          reference_asset_ids = COALESCE(${values[3]}::jsonb, reference_asset_ids),
          version = version + 1, updated_at = now()
        WHERE organization_id = ${organizationId} AND environment_id = ${id}
          AND version = ${expectedVersion} AND archived_at IS NULL
        RETURNING environment_id AS id, organization_id, project_id, 'environment'::text AS kind, name, description,
          canonical_traits, reference_asset_ids, version, created_at, updated_at, archived_at
      `;
    });
    if (!rows[0]) throw new Error('profile version conflict');
    return profileFromRow(rows[0]);
  }

  async archive(organizationId: string, id: string) {
    const current = await this.get(organizationId, id);
    if (!current) throw new Error('profile not found');
    const rows = await db.tx({ organizationId }, (q) => current.kind === 'character'
      ? q<ProfileRow[]>`
          UPDATE saas.character_profiles SET archived_at = now(), updated_at = now()
          WHERE organization_id = ${organizationId} AND character_id = ${id}
          RETURNING character_id AS id, organization_id, project_id, 'character'::text AS kind, name, description,
            canonical_traits, reference_asset_ids, version, created_at, updated_at, archived_at
        `
      : q<ProfileRow[]>`
          UPDATE saas.environment_profiles SET archived_at = now(), updated_at = now()
          WHERE organization_id = ${organizationId} AND environment_id = ${id}
          RETURNING environment_id AS id, organization_id, project_id, 'environment'::text AS kind, name, description,
            canonical_traits, reference_asset_ids, version, created_at, updated_at, archived_at
        `);
    if (!rows[0]) throw new Error('profile not found');
    return profileFromRow(rows[0]);
  }
}
const profileService = new ContinuityProfileService(new PostgresProfileStore());
const imageJobStore = new PostgresImageGenerationStore(db) as ImageGenerationStore;
const falVideo = (process.env.FAL_KEY ?? env.FAL_KEY)
  ? new FalProvider({
      apiKey: process.env.FAL_KEY ?? env.FAL_KEY,
      videoModel: process.env.FAL_VIDEO_MODEL ?? env.FAL_VIDEO_MODEL,
      textVideoModel: process.env.FAL_TEXT_VIDEO_MODEL ?? env.FAL_TEXT_VIDEO_MODEL,
    })
  : undefined;
const generationProviders = new ProviderRegistry();
if (falVideo) generationProviders.register(falVideo);
const videoGeneration = new VideoGenerationService(new PostgresVideoGenerationStore(db) as VideoGenerationStore, {
  get: (id: string): VideoGenProvider => {
    const provider = generationProviders.byCapability('video-generation').find((candidate) => candidate.id === id);
    if (!provider) throw new Error(`video generation provider ${id} is not registered or does not expose video-generation capability`);
    return provider as VideoGenProvider;
  },
}, {
  estimate: (provider, model, request) => {
    if (provider !== 'fal' || !['minimax/h3-max-turbo/image-to-video','minimax/h3-max-turbo/text-to-video'].includes(model)) throw new Error('unsupported video provider or model');
    return request.durationSeconds * 0.015;
  },
  authorize: async (organizationId, estimate, maxCostUsd) => {
    if (estimate > maxCostUsd) throw new Error('estimated video cost exceeds request limit');
    await repo.usage.enforce(organizationId, 'AI_CALLS', 1);
  },
  record: async (organizationId, job, request, estimate) => {
    await repo.usage.record({
      schemaVersion: '1.0.0', eventId: 'video_' + job.providerJobId, organizationId,
      provider: 'fal', operation: 'AI_GENERATION', units: request.durationSeconds,
      costKind: 'ESTIMATED', estimatedCostUsd: estimate, timestamp: new Date().toISOString(),
      metadata: { jobId: job.providerJobId, model: job.model, mode: request.mode },
    });
  },
});
const bytePlusKey = process.env.BYTEPLUS_API_KEY ?? env.BYTEPLUS_API_KEY;
const seedreamEndpoint = process.env.BYTEPLUS_SEEDREAM_MODEL ?? env.BYTEPLUS_SEEDREAM_MODEL;
const byteplus = bytePlusKey && seedreamEndpoint
  ? new BytePlusProvider({
      apiKey: bytePlusKey,
      model: seedreamEndpoint,
      baseUrl: process.env.BYTEPLUS_BASE_URL ?? env.BYTEPLUS_BASE_URL,
    })
  : undefined;
const imageProviders = {
  get: (id: string) => {
    if (id !== 'byteplus' || !byteplus) throw new Error('BytePlus Seedream is not configured. Set BYTEPLUS_API_KEY and BYTEPLUS_SEEDREAM_MODEL on the server.');
    return byteplus;
  },
};
const imageWorker = imageQueueTransport ? undefined : new ImageGenerationWorker(imageJobStore, imageProviders);
const imageQueue = {
  enqueue: async (jobId: string, organizationId: string) => {
    if (imageQueueTransport) {
      await imageQueueTransport.add('generate-image', { jobId, organizationId }, {
        jobId,
        attempts: 3,
        backoff: { type: 'exponential', delay: 2_000 },
        removeOnComplete: { age: 3_600, count: 200 },
        removeOnFail: { age: 7 * 86_400, count: 1_000 },
      });
      return;
    }
    if (!imageWorker) throw new Error('image generation worker is unavailable');
    setTimeout(() => {
      void imageWorker.process(organizationId, jobId).catch((error) => console.error('image worker failed', error));
    }, 0);
  },
};
const imageGeneration = new ImageGenerationService(imageJobStore, imageQueue, {
  estimate: (provider, model, request) => {
    if (provider !== 'byteplus' || model !== seedreamEndpoint) throw new Error('unsupported image provider or model');
    if (request.resolution && !['1k', '1.5k', '2k', '1K', '1.5K', '2K'].includes(request.resolution)) throw new Error('Seedream resolution must be 1k, 1.5k or 2k');
    return Number(process.env.BYTEPLUS_SEEDREAM_ESTIMATED_COST_USD ?? env.BYTEPLUS_SEEDREAM_ESTIMATED_COST_USD ?? 0.045);
  },
  authorize: async (organizationId, estimate, max) => {
    if (estimate > max) throw new Error('image estimate exceeds request budget');
    await repo.usage.enforce(organizationId, 'AI_CALLS', 1);
  },
});
const deepseekKey = process.env.DEEPSEEK_API_KEY ?? env.DEEPSEEK_API_KEY;
const deepseek = deepseekKey ? new DeepSeekProvider({
  apiKey: deepseekKey,
  baseUrl: process.env.DEEPSEEK_BASE_URL ?? env.DEEPSEEK_BASE_URL,
  defaultModel: process.env.DEEPSEEK_MODEL ?? env.DEEPSEEK_MODEL ?? 'deepseek-chat',
  inputCostPerMillionUsd: Number(process.env.DEEPSEEK_INPUT_COST_PER_MILLION_USD ?? env.DEEPSEEK_INPUT_COST_PER_MILLION_USD ?? 0),
  outputCostPerMillionUsd: Number(process.env.DEEPSEEK_OUTPUT_COST_PER_MILLION_USD ?? env.DEEPSEEK_OUTPUT_COST_PER_MILLION_USD ?? 0),
}) : undefined;
const firecrawlKey = process.env.FIRECRAWL_API_KEY ?? env.FIRECRAWL_API_KEY;
const firecrawlBaseUrl = process.env.FIRECRAWL_BASE_URL ?? env.FIRECRAWL_BASE_URL;
const firecrawl = firecrawlKey || firecrawlBaseUrl ? new FirecrawlProvider({ apiKey: firecrawlKey, baseUrl: firecrawlBaseUrl }) : undefined;
const searxngBaseUrl = process.env.SEARXNG_BASE_URL ?? env.SEARXNG_BASE_URL;
const searxng = searxngBaseUrl ? new SearxngProvider({ baseUrl: searxngBaseUrl }) : undefined;
const sfxLibraryDirectory = process.env.CINEFLOW_SFX_LIBRARY_DIR ?? env.CINEFLOW_SFX_LIBRARY_DIR ?? 'assets/sfx-library';
const sfxLibraryOrganizationId = process.env.CINEFLOW_SFX_LIBRARY_ORGANIZATION_ID ?? env.CINEFLOW_SFX_LIBRARY_ORGANIZATION_ID ?? process.env.CINEFLOW_MCP_ORGANIZATION_ID ?? env.CINEFLOW_MCP_ORGANIZATION_ID ?? 'default';
const sfxDirectory = process.env.CINEFLOW_SFX_DIR ?? env.CINEFLOW_SFX_DIR ?? 'assets/sfx';
process.env.CINEFLOW_SFX_DIR ??= sfxDirectory;
const researchService = {
  research: async (query: string) => {
    if (!firecrawl && !searxng) throw new Error('Configure FIRECRAWL_API_KEY/FIRECRAWL_BASE_URL or SEARXNG_BASE_URL to enable web research');
    let results: Awaited<ReturnType<FirecrawlProvider['search']>>;
    let provider: 'firecrawl' | 'searxng' = firecrawl ? 'firecrawl' : 'searxng';
    try { results = await (firecrawl ?? searxng!).search({ query, limit: 6 }); }
    catch (error) {
      if (!searxng || !firecrawl) throw error;
      provider = 'searxng';
      results = await searxng.search({ query, limit: 6 });
    }
    if (provider === 'firecrawl' && firecrawl) {
      return await Promise.all(results.slice(0, 5).map(async (source) => {
        try { return await firecrawl.scrape({ url: source.url, maxLength: 12000 }); }
        catch { return source; }
      }));
    }
    return results;
  },
};
const creativeService = {
  generate: async (kind: string, input: Record<string, unknown>) => {
    if (!deepseek) throw new Error('DEEPSEEK_API_KEY is not configured on the CINEFLOW server');
    const organizationId = String(input.organizationId ?? '');
    const projectId = String(input.projectId ?? 'default');
    const storedResearch = await studioDocuments.get(organizationId, projectId, 'research');
    const savedSources = (storedResearch?.content as { sources?: unknown[] } | undefined)?.sources ?? [];
    const sources = Array.isArray(input.sources) ? input.sources : savedSources;
    const [allCharacters, allEnvironments] = await Promise.all([
      profileService.listCharacters(organizationId, projectId),
      profileService.listEnvironments(organizationId, projectId),
    ]);
    const characterIds = Array.isArray(input.characterIds) ? input.characterIds.map(String) : [];
    const environmentIds = Array.isArray(input.environmentIds) ? input.environmentIds.map(String) : [];
    const continuity = {
      characters: allCharacters.filter((profile) => characterIds.length === 0 || characterIds.includes(profile.id)).map((profile) => ({
        id: profile.id, name: profile.name, description: profile.description,
        canonicalTraits: profile.canonicalTraits, referenceAssetIds: profile.referenceAssetIds,
      })),
      environments: allEnvironments.filter((profile) => environmentIds.length === 0 || environmentIds.includes(profile.id)).map((profile) => ({
        id: profile.id, name: profile.name, description: profile.description,
        canonicalTraits: profile.canonicalTraits, referenceAssetIds: profile.referenceAssetIds,
      })),
    };
    const continuityContext = JSON.stringify(continuity);
    const sourceContext = sources.map((source, index) => {
      const item = source as { title?: string; url?: string; markdown?: string };
      return `SOURCE ${index + 1}: ${item.title ?? 'Untitled'}\nURL: ${item.url ?? ''}\n${(item.markdown ?? '').slice(0, 10000)}`;
    }).join('\n\n');
    const instructions: Record<string, string> = {
      story_brief: 'Create a production-ready story brief with premise, audience, angle, key questions, narrative arc, evidence needs and risks.',
      script: 'Write a complete documentary/video script with narration, scene headings, on-screen text and visual direction. Keep factual claims tied to the supplied source material and mark claims needing verification.',
      creative_blueprint: 'Create a creative blueprint with visual language, tone, pacing, shot grammar, sound direction, a restrained sound-effects palette, music direction, intentional silence rules, continuity rules and channel adaptation.',
      scene_plan: 'Create a scene-by-scene plan with scene ID, purpose, narration, visual description, shot size, camera movement, location, duration, continuity references and specific sound design cues. For each useful effect, provide a concise searchable sound description, scene-local timing, duration and whether it is ambience, impact, movement or transition. Do not force effects into every scene. Return valid JSON.',
      storyboard: 'Turn the supplied scene plan into a storyboard of ordered shots. Include sound cues only where they improve the scene, with a searchable description and intended timing. Return valid JSON with sceneId, title, shot, durationSeconds, narration, visualDescription, cameraMovement, referenceNeeds and soundCues.',
    };
    const completion = await deepseek.complete({
      model: process.env.DEEPSEEK_MODEL ?? env.DEEPSEEK_MODEL ?? 'deepseek-chat',
      messages: [
        { role: 'system', content: 'You are the CINEFLOW creative production engine. Follow the requested output format, avoid invented facts, preserve source URLs and distinguish verified information from assumptions.' },
        { role: 'user', content: `TASK: ${instructions[kind] ?? 'Create the requested production document.'}\n\nINPUT:\n${JSON.stringify(input)}\n\nRESEARCH SOURCES:\n${sourceContext}\n\nCONTINUITY BIBLE:\n${continuityContext}\nTreat supplied canonical character and environment traits as locked continuity requirements. Keep names, appearance, wardrobe, proportions, locations and defining details consistent across scenes. Preserve reference asset IDs in the output where relevant.\n\nReturn the requested document only. Include source URLs where factual claims rely on research.` },
      ],
      temperature: 0.4,
      maxTokens: 8000,
      ...(kind === 'scene_plan' || kind === 'storyboard' ? { jsonSchema: { type: 'object', properties: { scenes: { type: 'array', items: { type: 'object' } } }, required: ['scenes'] } } : {}),
    });
    return { content: completion.structured ?? completion.text, model: completion.model, usage: completion.usage };
  },
};
class PostgresStudioDocumentStore {
  async get(organizationId: string, projectId: string, documentType: string) {
    const rows = await db.tx({ organizationId }, (q) => q`
      SELECT document_type, content, version, updated_at
      FROM saas.studio_documents
      WHERE organization_id = ${organizationId} AND project_id = ${projectId}
        AND document_type = ${documentType}
      ORDER BY version DESC LIMIT 1
    `);
    const row = rows[0];
    return row ? {
      documentType: row.document_type,
      content: row.content,
      version: Number(row.version),
      updatedAt: new Date(row.updated_at).toISOString(),
    } : undefined;
  }

  async save(organizationId: string, projectId: string, documentType: string, content: unknown, userId: string) {
    return db.tx({ organizationId }, async (q) => {
      const lockKey = [organizationId, projectId, documentType].join(':');
      await q`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`;
      const versions = await q`
        SELECT COALESCE(MAX(version), 0) + 1 AS next_version
        FROM saas.studio_documents
        WHERE organization_id = ${organizationId} AND project_id = ${projectId}
          AND document_type = ${documentType}
      `;
      const version = Number(versions[0]?.next_version ?? 1);
      const updatedAt = new Date().toISOString();
      await q`
        INSERT INTO saas.studio_documents
          (document_id, organization_id, project_id, document_type, version, content, created_by, created_at, updated_at)
        VALUES
          (${'doc_' + crypto.randomUUID().replaceAll('-', '')}, ${organizationId}, ${projectId},
           ${documentType}, ${version}, ${JSON.stringify(content)}::jsonb, ${userId}, ${updatedAt}, ${updatedAt})
      `;
      return { documentType, content, version, updatedAt };
    });
  }
}
const studioDocuments = new PostgresStudioDocumentStore();
const studioBackend = {
  handle: async ({ organizationId, userId, action, payload }: { organizationId: string; userId: string; action: string; payload: unknown }) => {
    const input = (payload && typeof payload === 'object' ? payload : {}) as Record<string, unknown>;
    const projectId = String(input.projectId ?? 'default');
    if (action === 'images' && input.idempotencyKey) {
      if (!byteplus) throw new Error('BytePlus Seedream is not configured. Set BYTEPLUS_API_KEY and BYTEPLUS_SEEDREAM_MODEL on the server.');
      const result = await imageGeneration.create({
        organizationId, projectId, createdBy: userId,
        idempotencyKey: String(input.idempotencyKey),
        provider: String(input.provider ?? 'byteplus'),
        model: String(input.model ?? seedreamEndpoint),
        request: input.request as { prompt: string; aspectRatio?: 'landscape' | 'portrait' | 'square'; resolution?: string; negativePrompt?: string; referenceImageUrls?: string[] },
        maxCostUsd: Number(input.maxCostUsd ?? 0.1),
      });
      if (!result.replayed) {
        await repo.usage.record({
          schemaVersion: '1.0.0',
          eventId: 'usage_' + result.job.jobId,
          organizationId,
          provider: 'byteplus',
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
    if (action === 'characters/update') return { profile: await profileService.update(organizationId, String(input.id), Number(input.expectedVersion), input.patch as never) };
    if (action === 'characters/archive') return { profile: await profileService.archive(organizationId, String(input.id)) };
    if (action === 'characters') return { profiles: await profileService.listCharacters(organizationId, projectId) };
    if (action === 'environments' && input.name) {
      return { profile: await profileService.createEnvironment({
        organizationId, projectId, name: String(input.name), description: String(input.description ?? ''),
        canonicalTraits: (input.canonicalTraits ?? {}) as Record<string, string | number | boolean | string[]>,
        referenceAssetIds: Array.isArray(input.referenceAssetIds) ? input.referenceAssetIds.map(String) : [],
      }) };
    }
    if (action === 'environments/update') return { profile: await profileService.update(organizationId, String(input.id), Number(input.expectedVersion), input.patch as never) };
    if (action === 'environments/archive') return { profile: await profileService.archive(organizationId, String(input.id)) };
    if (action === 'environments') return { profiles: await profileService.listEnvironments(organizationId, projectId) };
    const documentMatch = action.match(/^documents\/(research|creative_brief|script|creative_blueprint|scene_plan|storyboard|timeline)$/);
    if (documentMatch) {
      const type = documentMatch[1]!;
      if (input.content !== undefined) {
        const record = await studioDocuments.save(organizationId, projectId, type, input.content, userId);
        return { document: record };
      }
      const saved = await studioDocuments.get(organizationId, projectId, type);
      return { document: saved ?? { documentType: type, content: null, version: 0 } };
    }
    throw new Error('unknown Creative Studio action: ' + action);
  },
};

const agentApi = new AgentApi({
  keys: agentKeys,
  backend: agentBackend as never,
  artifacts: artifactStorageAdapter as never,
});

export { db, repo, agentKeys, artifacts, projectAssets, controlPlane, productionService, agentApi, imageGeneration, studioBackend, falVideo };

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

    const url = new URL(req.url ?? '/', `http://${req.headers.host ?? '127.0.0.1'}`);
    if (url.pathname.startsWith('/api/channel-intelligence/')) {
      const bearer = req.headers.authorization?.match(/^Bearer\\s+(.+)$/i)?.[1] ?? '';
      const session = bearer ? await webSessions.validate(bearer) : undefined;
      if (!session) { res.writeHead(401, { 'content-type': 'application/json' }); res.end(JSON.stringify({ message: 'Authentication required' })); return; }
      const send = (status: number, payload: unknown) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(payload)); };
      const readBody = async () => {
        let raw = '';
        for await (const chunk of req) { raw += chunk; if (raw.length > 100_000) throw new Error('Request body too large'); }
        return raw ? JSON.parse(raw) as Record<string, unknown> : {};
      };
      try {
        if (req.method === 'GET' && url.pathname === '/api/channel-intelligence/strategies') {
          const channelId = url.searchParams.get('channelId') ?? '';
          if (!channelId) throw new Error('channelId is required');
          const strategies = await channelIntelligence.listStrategies(session.organizationId, session.userId, channelId);
          send(200, { strategies, active: strategies.find(strategy => strategy.status === 'active') ?? null }); return;
        }
        if (req.method === 'GET' && url.pathname === '/api/channel-intelligence/run') {
          const runId = url.searchParams.get('runId') ?? '';
          if (!runId) throw new Error('runId is required');
          const run = await channelIntelligence.getRun(session.organizationId, session.userId, runId);
          if (!run) { send(404, { message: 'Research run not found' }); return; }
          send(200, { run }); return;
        }
        if (req.method === 'POST' && url.pathname === '/api/channel-intelligence/research') {
          const input = await readBody(), channelId = String(input.channelId ?? ''), mode = String(input.mode ?? '');
          if (!channelId || !['new_channel','niche_review'].includes(mode)) throw new Error('channelId and a valid research mode are required');
          const queries = Array.isArray(input.queries) ? input.queries.map(String).map(query => query.trim()).filter(Boolean) : [];
          if (queries.length < 1 || queries.length > 5 || queries.some(query => query.length < 2)) throw new Error('Provide 1 to 5 search queries, each at least two characters long');
          const run = await channelIntelligence.start({ organizationId: session.organizationId, userId: session.userId, channelId, mode: mode as 'new_channel'|'niche_review' });
          const webhookUrl = process.env.CINEFLOW_N8N_CHANNEL_INTELLIGENCE_URL ?? env.CINEFLOW_N8N_CHANNEL_INTELLIGENCE_URL;
          if (webhookUrl) {
            const response = await fetch(webhookUrl, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ channelId, mode, queries, researchRunId: run.id }), signal: AbortSignal.timeout(240_000) });
            const body = await response.text();
            if (!response.ok) throw new Error('n8n workflow failed (' + response.status + '): ' + body.slice(0, 500));
            let report: unknown = body; try { report = JSON.parse(body); } catch { /* retain text */ }
            send(200, { run, workflowTriggered: true, report }); return;
          }
          send(201, { run, workflowTriggered: false, nextStep: 'Configure CINEFLOW_N8N_CHANNEL_INTELLIGENCE_URL to trigger n8n from this dashboard. Otherwise call the webhook with this run ID, channel ID, mode and queries.' }); return;
        }
        if (req.method === 'POST' && url.pathname === '/api/channel-intelligence/approve') {
          const input = await readBody(), runId = String(input.researchRunId ?? ''), candidateId = String(input.candidateId ?? '');
          if (!runId || !candidateId) throw new Error('researchRunId and candidateId are required');
          const approved = await channelIntelligence.approve({ organizationId: session.organizationId, userId: session.userId, runId, candidateId });
          send(200, { approved }); return;
        }
        send(404, { message: 'Unknown channel-intelligence endpoint' });
      } catch (error) { send(400, { message: error instanceof Error ? error.message : 'Channel intelligence request failed' }); }
      return;
    }
    if (req.method === 'GET' && url.pathname === '/healthz') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ status: 'ok' }));
      return;
    }
    if (req.method === 'GET' && url.pathname === '/readyz') {
      try {
        await db.tx({}, (q) => q`SELECT 1`);
        if (productionMode && (!productionQueue || !imageQueueTransport)) throw new Error('queue transport unavailable');
        if (productionQueue) await productionQueue.getJobCounts('waiting', 'active');
        if (imageQueueTransport) await imageQueueTransport.getJobCounts('waiting', 'active');
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ status: 'ready', database: 'ok', queues: productionQueueConnection ? 'ok' : 'development-inline' }));
      } catch {
        res.writeHead(503, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ status: 'not_ready' }));
      }
      return;
    }
    // Stateless Streamable HTTP MCP endpoint. All tools call the same application services as REST and Studio.
    if (url.pathname === '/mcp' && req.method === 'POST') {
      const expected = process.env.CINEFLOW_MCP_TOKEN ?? env.CINEFLOW_MCP_TOKEN;
      const authorization = req.headers.authorization ?? '';
      const supplied = authorization.match(/^Bearer\s+(.+)$/i)?.[1] ?? '';
      const masterTokenAuthorized = Boolean(expected && supplied.length === expected.length && timingSafeEqual(Buffer.from(supplied, 'utf8'), Buffer.from(expected, 'utf8')));
      let scopedAgentContext: Awaited<ReturnType<AgentApi['authenticate']>> | undefined;
      if (!masterTokenAuthorized) {
        try { scopedAgentContext = await agentApi.authenticate(supplied); }
        catch {
          res.writeHead(401, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32001, message: 'unauthorized' } }));
          return;
        }
      }
      let body = '';
      for await (const chunk of req) {
        body += chunk;
        if (body.length > 1_000_000) {
          res.writeHead(413, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'request body too large' } }));
          return;
        }
      }
      let rpc: { jsonrpc?: string; id?: string | number | null; method?: string; params?: Record<string, unknown> };
      try { rpc = JSON.parse(body) as typeof rpc; } catch {
        res.writeHead(400, { 'content-type': 'application/json' }); res.end('{}'); return;
      }
      const id = rpc.id ?? null;
      const organizationId = scopedAgentContext?.organizationId ?? process.env.CINEFLOW_MCP_ORGANIZATION_ID ?? env.CINEFLOW_MCP_ORGANIZATION_ID ?? 'default';
      const userId = scopedAgentContext ? 'agent:' + scopedAgentContext.key.keyId : process.env.CINEFLOW_MCP_USER_ID ?? env.CINEFLOW_MCP_USER_ID ?? 'mcp-agent';
      const objectSchema = (properties: Record<string, unknown>, required: string[] = []) => ({
        type: 'object', properties, required, additionalProperties: false,
      });
      const stringField = { type: 'string' };
      const project = { type: 'string', description: 'CINEFLOW project ID' };
      const idempotency = { type: 'string', minLength: 8 };
      const tools = [
        { name: 'cineflow_create_agent_key', description: 'Create a new scoped agent API key. Master MCP token only. The raw key is returned once and must be stored securely by the caller.', inputSchema: objectSchema({ keyId: stringField, label: stringField, scopes: { type: 'array', items: { type: 'string', enum: ['production:create','production:read','production:control','artifact:read','quality:read','channel:read','research:read','studio:read','studio:write','generation:image','generation:video','generation:read','generation:cancel','audio:search','audio:import'] }, minItems: 1, uniqueItems: true } }, ['keyId','label','scopes']) },
        { name: 'cineflow_list_agent_keys', description: 'List agent keys for this organization without exposing key hashes or raw secrets. Master MCP token only.', inputSchema: objectSchema({}) },
        { name: 'cineflow_revoke_agent_key', description: 'Revoke an agent API key. Master MCP token only.', inputSchema: objectSchema({ keyId: stringField }, ['keyId']) },
        { name: 'cineflow_list_available_models', description: 'List configured image, video and language models available to this CINEFLOW deployment.', inputSchema: objectSchema({}) },
        { name: 'cineflow_start_channel_research', description: 'Start an explicit new-channel niche research run or deliberate niche review. Requires a configured channel.', inputSchema: objectSchema({ channelId: stringField, mode: { type: 'string', enum: ['new_channel','niche_review'] } }, ['channelId','mode']) },
        { name: 'cineflow_collect_channel_evidence', description: 'Collect public YouTube search results, video statistics and channel metadata through the official YouTube Data API. Private competitor analytics are unavailable.', inputSchema: objectSchema({ researchRunId: stringField, queries: { type: 'array', items: stringField, minItems: 1, maxItems: 5 } }, ['researchRunId','queries']) },
        { name: 'cineflow_get_channel_research', description: 'Read a channel-level research run and its evidence-backed niche candidates.', inputSchema: objectSchema({ researchRunId: stringField }, ['researchRunId']) },
        { name: 'cineflow_submit_niche_candidates', description: 'Save evidence-backed niche candidates for human review. Scores must be supported by supplied source evidence.', inputSchema: objectSchema({ researchRunId: stringField, candidates: { type: 'array', minItems: 1, maxItems: 20, items: {
            type: 'object', additionalProperties: false,
            required: ['id','niche','subNiche','audience','rationale','signals','evidence','risks','contentAngles'],
            properties: {
              id: stringField, niche: stringField, subNiche: stringField, audience: stringField, rationale: stringField,
              signals: { type: 'object', additionalProperties: false, required: ['audienceDemand','competitorGap','momentum','engagement','monetizationFit','productionFeasibility'], properties: {
                audienceDemand: { type: 'number' }, competitorGap: { type: 'number' }, momentum: { type: 'number' }, engagement: { type: 'number' }, monetizationFit: { type: 'number' }, productionFeasibility: { type: 'number' },
              } },
              evidence: { type: 'array', minItems: 1, items: { type: 'object', additionalProperties: false, required: ['id','sourceType','sourceUrl','observedAt','claim'], properties: {
                id: stringField, sourceType: { type: 'string', enum: ['youtube_video','youtube_channel','youtube_search','trend','community','web'] }, sourceUrl: { type: 'string' }, observedAt: { type: 'string' }, claim: stringField, metricName: stringField, metricValue: { type: 'number' },
              } } },
              risks: { type: 'array', items: stringField }, contentAngles: { type: 'array', items: stringField },
            },
          } } }, ['researchRunId','candidates']) },
        { name: 'cineflow_approve_niche_selection', description: 'Explicitly approve one candidate and create a new versioned active channel strategy. Master token only.', inputSchema: objectSchema({ researchRunId: stringField, candidateId: stringField }, ['researchRunId','candidateId']) },
        { name: 'cineflow_get_channel_strategies', description: 'Read the current active channel strategy and its version history.', inputSchema: objectSchema({ channelId: stringField }, ['channelId']) },
        { name: 'cineflow_get_youtube_quota', description: 'Read the YouTube Data API quota budget and remaining units for this server process.', inputSchema: objectSchema({}) },
        { name: 'cineflow_youtube_market_intelligence', description: 'Run evidence-based YouTube market intelligence using the existing official Data API and research services. Covers channel outliers, small-channel discovery, competitor formats, audience comments, historical trends, title formulas, thumbnail candidates, sponsor leads and visible revenue signals. Stores comparable snapshots per organization. Comment collection is quota-limited. Thumbnail composition claims require visual observations.', inputSchema: objectSchema({ query: stringField, channelId: stringField, commentLimit: { type: 'integer', minimum: 0, maximum: 10 }, thumbnailObservations: { type: 'array', maxItems: 30, items: { type: 'object', additionalProperties: false, required: ['videoId','composition'], properties: { videoId: stringField, composition: stringField, subjectCount: { type: 'integer', minimum: 0 }, textWords: { type: 'integer', minimum: 0 }, facePresent: { type: 'boolean' }, dominantColors: { type: 'array', items: stringField }, visualDevice: stringField } } } }, ['query']) },
        { name: 'cineflow_research_topic', description: 'Research a topic inside the channel’s approved niche. Requires channelId and an active approved channel strategy.', inputSchema: objectSchema({ projectId: project, channelId: stringField, query: stringField }, ['projectId','channelId','query']) },
        { name: 'cineflow_search_sound_effects', description: 'Search the locally installed, license-accepted sound-effects library by filename, folder and metadata. No external API key or recurring provider fee is required.', inputSchema: objectSchema({ projectId: project, query: stringField, limit: { type: 'integer', minimum: 1, maximum: 50 } }, ['query']) },
        { name: 'cineflow_import_sound_effect', description: 'Select a sound from the local licensed library, copy it into the renderer working audio directory and return a timeline synchronization cue. Sound files remain local and are only used synchronized in the user’s video projects.', inputSchema: objectSchema({ projectId: project, soundId: stringField, startMs: { type: 'integer', minimum: 0 }, sceneId: stringField }, ['soundId','startMs']) },
        { name: 'cineflow_create_story_brief', description: 'Create a sourced story brief with DeepSeek from a topic and optional research.', inputSchema: objectSchema({ projectId: project, topic: stringField, audience: stringField, duration: stringField, sources: { type: 'array', items: { type: 'object' } } }, ['projectId','topic']) },
        { name: 'cineflow_generate_script', description: 'Generate a video or documentary script with DeepSeek and save it to the project.', inputSchema: objectSchema({ projectId: project, topic: stringField, brief: {}, audience: stringField, duration: stringField, tone: stringField, sources: { type: 'array', items: { type: 'object' } } }, ['projectId','topic']) },
        { name: 'cineflow_create_creative_blueprint', description: 'Create the creative direction and visual language for a production.', inputSchema: objectSchema({ projectId: project, script: {}, channel: stringField, visualStyle: stringField, tone: stringField }, ['projectId','script']) },
        { name: 'cineflow_create_scene_plan', description: 'Create a structured scene plan from a script and creative brief.', inputSchema: objectSchema({ projectId: project, script: {}, brief: {}, targetDuration: stringField, channel: stringField }, ['projectId','script']) },
        { name: 'cineflow_generate_storyboard', description: 'Turn a scene plan into a structured storyboard for the Studio.', inputSchema: objectSchema({ projectId: project, scenePlan: {}, characterIds: { type: 'array', items: stringField }, environmentIds: { type: 'array', items: stringField } }, ['projectId','scenePlan']) },
        { name: 'cineflow_get_document', description: 'Read a saved research, brief, script, creative blueprint, scene plan, storyboard or timeline document.', inputSchema: objectSchema({ projectId: project, documentType: { type: 'string', enum: ['research','creative_brief','script','creative_blueprint','scene_plan','storyboard','timeline'] } }, ['documentType']) },
        { name: 'cineflow_update_document', description: 'Save or revise a project production document.', inputSchema: objectSchema({ projectId: project, documentType: { type: 'string', enum: ['research','creative_brief','script','creative_blueprint','scene_plan','storyboard','timeline'] }, content: {} }, ['documentType','content']) },
        { name: 'cineflow_estimate_generation_cost', description: 'Estimate image or video generation cost before submitting a paid job.', inputSchema: objectSchema({ kind: { type: 'string', enum: ['image','video'] }, model: stringField, durationSeconds: { type: 'number', minimum: 1 }, resolution: stringField }, ['kind','model']) },
        { name: 'cineflow_generate_image', description: 'Generate a Seedream image through BytePlus ModelArk. Returns an asynchronous CINEFLOW image job.', inputSchema: objectSchema({ prompt: stringField, projectId: project, aspectRatio: { type: 'string', enum: ['landscape','portrait','square'] }, resolution: { type: 'string', enum: ['1k','1.5k','2k'] }, referenceImageUrls: { type: 'array', items: stringField, maxItems: 10 }, maxCostUsd: { type: 'number', minimum: 0 }, idempotencyKey: idempotency }, ['prompt','idempotencyKey']) },
        { name: 'cineflow_list_image_jobs', description: 'List image generation jobs for a project.', inputSchema: objectSchema({ projectId: project }) },
        { name: 'cineflow_list_project_assets', description: 'List generated media assets stored in the tenant-scoped project asset catalog.', inputSchema: objectSchema({ projectId: project }) },
        { name: 'cineflow_get_image_job', description: 'Get an image generation job and its output.', inputSchema: objectSchema({ jobId: stringField }, ['jobId']) },
        { name: 'cineflow_cancel_image_job', description: 'Cancel an image generation job.', inputSchema: objectSchema({ jobId: stringField }, ['jobId']) },
        { name: 'cineflow_submit_video_generation', description: 'Submit an asynchronous MiniMax H3 Max Turbo text-to-video or image-to-video job through fal.ai.', inputSchema: objectSchema({ mode: { type: 'string', enum: ['text-to-video','image-to-video'] }, prompt: stringField, imageUrl: stringField, durationSeconds: { type: 'number', minimum: 2, maximum: 30 }, resolution: { type: 'string', enum: ['480P','768P','1080P'] }, projectId: project, maxCostUsd: { type: 'number', minimum: 0 }, idempotencyKey: idempotency }, ['mode','prompt','durationSeconds','idempotencyKey']) },
        { name: 'cineflow_list_video_jobs', description: 'List video generation jobs for a project.', inputSchema: objectSchema({ projectId: project }) },
        { name: 'cineflow_get_video_job', description: 'Poll a fal video job and return the output URL when ready.', inputSchema: objectSchema({ jobId: stringField }, ['jobId']) },
        { name: 'cineflow_cancel_video_job', description: 'Cancel a queued fal video generation job when the provider permits it.', inputSchema: objectSchema({ jobId: stringField }, ['jobId']) },
        { name: 'cineflow_create_character', description: 'Create a versioned character profile for visual continuity.', inputSchema: objectSchema({ projectId: project, name: stringField, description: stringField, canonicalTraits: { type: 'object' }, referenceAssetIds: { type: 'array', items: stringField } }, ['name']) },
        { name: 'cineflow_list_characters', description: 'List project character profiles.', inputSchema: objectSchema({ projectId: project }) },
        { name: 'cineflow_update_character', description: 'Update a character profile using optimistic version checking.', inputSchema: objectSchema({ id: stringField, expectedVersion: { type: 'integer', minimum: 1 }, patch: { type: 'object' } }, ['id','expectedVersion','patch']) },
        { name: 'cineflow_archive_character', description: 'Archive a character profile.', inputSchema: objectSchema({ id: stringField }, ['id']) },
        { name: 'cineflow_create_environment', description: 'Create a versioned environment profile for visual continuity.', inputSchema: objectSchema({ projectId: project, name: stringField, description: stringField, canonicalTraits: { type: 'object' }, referenceAssetIds: { type: 'array', items: stringField } }, ['name']) },
        { name: 'cineflow_list_environments', description: 'List project environment profiles.', inputSchema: objectSchema({ projectId: project }) },
        { name: 'cineflow_update_environment', description: 'Update an environment profile using optimistic version checking.', inputSchema: objectSchema({ id: stringField, expectedVersion: { type: 'integer', minimum: 1 }, patch: { type: 'object' } }, ['id','expectedVersion','patch']) },
        { name: 'cineflow_archive_environment', description: 'Archive an environment profile.', inputSchema: objectSchema({ id: stringField }, ['id']) },
        { name: 'cineflow_get_storyboard', description: 'Read the project storyboard document.', inputSchema: objectSchema({ projectId: project }) },
        { name: 'cineflow_update_storyboard', description: 'Save the project storyboard document.', inputSchema: objectSchema({ projectId: project, content: {} }, ['content']) },
        { name: 'cineflow_get_timeline', description: 'Read the project timeline draft.', inputSchema: objectSchema({ projectId: project }) },
        { name: 'cineflow_update_timeline', description: 'Save a canonical TimelinePlan draft. A valid saved plan is consumed by the authoritative EditPlan and RenderPlan render pipeline.', inputSchema: objectSchema({ projectId: project, content: {} }, ['content']) },
        { name: 'cineflow_request_revision', description: 'Request a targeted revision using saved plans and assets. Save timeline edits in Studio first. Research, scripting, narration and AI asset generation are not restarted. Without sceneIds, the latest saved Studio timeline is used. Supply sceneIds only when specific visual assets need stock-footage replacement.', inputSchema: objectSchema({ productionId: stringField, reason: stringField, sceneIds: { type: 'array', items: stringField, uniqueItems: true } }, ['productionId','reason']) },
        { name: 'cineflow_list_pending_approvals', description: 'List pending human approval decisions for this organization.', inputSchema: objectSchema({}) },
        { name: 'cineflow_decide_approval', description: 'Record an approval decision and update the related production state.', inputSchema: objectSchema({ approvalId: stringField, decision: { type: 'string', enum: ['APPROVED','REJECTED','REVISION_REQUESTED'] } }, ['approvalId','decision']) },
        { name: 'cineflow_get_usage_summary', description: 'Read usage totals, estimated spend and production/AI quotas for this organization.', inputSchema: objectSchema({}) },
        { name: 'cineflow_create_production', description: 'Create a production using an existing organization channel and project.', inputSchema: objectSchema({ channelId: stringField, projectId: project, topic: stringField, llmProvider: { type: 'string', enum: ['OPENAI','ANTHROPIC','DEEPSEEK'] }, idempotencyKey: stringField }, ['channelId','topic']) },
        { name: 'cineflow_list_productions', description: 'List productions visible to the authenticated CINEFLOW organization.', inputSchema: objectSchema({ channelId: stringField, projectId: project }) },
        { name: 'cineflow_get_production', description: 'Get production status and metadata.', inputSchema: objectSchema({ productionId: stringField }, ['productionId']) },
        { name: 'cineflow_get_quality_status', description: 'Read quality status and stage results for a production.', inputSchema: objectSchema({ productionId: stringField }, ['productionId']) },
        { name: 'cineflow_list_production_artifacts', description: 'List artifacts created by a production.', inputSchema: objectSchema({ productionId: stringField }, ['productionId']) },
        { name: 'cineflow_get_artifact_download', description: 'Get a short-lived signed download URL for an artifact owned by the authenticated organization.', inputSchema: objectSchema({ artifactId: stringField }, ['artifactId']) },
        { name: 'cineflow_start_production', description: 'Start an existing production through the canonical CINEFLOW production pipeline.', inputSchema: objectSchema({ productionId: stringField }, ['productionId']) },
        { name: 'cineflow_pause_production', description: 'Pause a running production.', inputSchema: objectSchema({ productionId: stringField }, ['productionId']) },
        { name: 'cineflow_resume_production', description: 'Resume a paused production.', inputSchema: objectSchema({ productionId: stringField }, ['productionId']) },
        { name: 'cineflow_cancel_production', description: 'Cancel a production.', inputSchema: objectSchema({ productionId: stringField, reason: stringField }, ['productionId']) },
        { name: 'cineflow_retry_production', description: 'Retry a failed production.', inputSchema: objectSchema({ productionId: stringField }, ['productionId']) },
      ];
      const validateToolArguments = (toolName: string, input: Record<string, unknown>) => {
        const definition = tools.find((tool) => tool.name === toolName);
        if (!definition) throw new Error('unknown CINEFLOW MCP tool: ' + toolName);
        const schema = definition.inputSchema as {
          properties?: Record<string, { type?: string; enum?: unknown[]; minLength?: number; maxLength?: number; minimum?: number; maximum?: number; minItems?: number; maxItems?: number; uniqueItems?: boolean; items?: { type?: string } }>;
          required?: string[];
          additionalProperties?: boolean;
        };
        const properties = schema.properties ?? {};
        for (const key of schema.required ?? []) {
          if (!(key in input)) throw new Error(`MCP tool ${toolName} requires argument ${key}`);
        }
        for (const [key, value] of Object.entries(input)) {
          const rule = properties[key];
          if (!rule) {
            if (schema.additionalProperties === false) throw new Error(`MCP tool ${toolName} does not accept argument ${key}`);
            continue;
          }
          if (value === null || value === undefined) throw new Error(`MCP argument ${key} cannot be null`);
          const validType = rule.type === undefined
            || (rule.type === 'string' && typeof value === 'string')
            || (rule.type === 'number' && typeof value === 'number' && Number.isFinite(value))
            || (rule.type === 'integer' && typeof value === 'number' && Number.isInteger(value))
            || (rule.type === 'boolean' && typeof value === 'boolean')
            || (rule.type === 'object' && typeof value === 'object' && !Array.isArray(value))
            || (rule.type === 'array' && Array.isArray(value));
          if (!validType) throw new Error(`MCP argument ${key} must be ${rule.type ?? 'a valid value'}`);
          if (rule.enum && !rule.enum.includes(value)) throw new Error(`MCP argument ${key} has an unsupported value`);
          if (typeof value === 'string') {
            if (rule.minLength !== undefined && value.length < rule.minLength) throw new Error(`MCP argument ${key} is too short`);
            if (rule.maxLength !== undefined && value.length > rule.maxLength) throw new Error(`MCP argument ${key} is too long`);
          }
          if (typeof value === 'number') {
            if (rule.minimum !== undefined && value < rule.minimum) throw new Error(`MCP argument ${key} is below its minimum`);
            if (rule.maximum !== undefined && value > rule.maximum) throw new Error(`MCP argument ${key} exceeds its maximum`);
          }
          if (Array.isArray(value)) {
            if (rule.minItems !== undefined && value.length < rule.minItems) throw new Error(`MCP argument ${key} has too few items`);
            if (rule.maxItems !== undefined && value.length > rule.maxItems) throw new Error(`MCP argument ${key} has too many items`);
            if (rule.uniqueItems && new Set(value.map((item) => JSON.stringify(item))).size !== value.length) throw new Error(`MCP argument ${key} must contain unique items`);
            if (rule.items?.type) {
              const itemType = rule.items.type;
              if (value.some((item) => itemType === 'string' ? typeof item !== 'string' : itemType === 'object' ? typeof item !== 'object' || item === null || Array.isArray(item) : false)) {
                throw new Error(`MCP argument ${key} contains an invalid item`);
              }
            }
          }
        }
      };
      const result = async (): Promise<unknown> => {
        if (rpc.method === 'initialize') return {
          protocolVersion: '2025-06-18',
          capabilities: { tools: {} },
          serverInfo: { name: 'cineflow', version: '0.3.0' },
        };
        if (rpc.method === 'notifications/initialized') return {};
        if (rpc.method === 'ping') return {};
        if (rpc.method === 'tools/list') return { tools };
        if (rpc.method !== 'tools/call') throw new Error('unsupported MCP method');
        const params = rpc.params ?? {};
        const name = String(params.name ?? '');
        const args = (params.arguments ?? {}) as Record<string, unknown>;
        if (!args || typeof args !== 'object' || Array.isArray(args)) throw new Error('MCP tool arguments must be an object');
        validateToolArguments(name, args);
        const pid = String(args.projectId ?? 'default');
        const requiredScope = name === 'cineflow_import_sound_effect' ? 'audio:import'
          : name === 'cineflow_search_sound_effects' ? 'audio:search'
          : ['cineflow_research_topic','cineflow_start_channel_research','cineflow_collect_channel_evidence','cineflow_get_channel_research','cineflow_get_channel_strategies','cineflow_get_youtube_quota','cineflow_youtube_market_intelligence'].includes(name) ? 'research:read'
          : name === 'cineflow_submit_niche_candidates' ? 'studio:write'
          : name === 'cineflow_approve_niche_selection' ? undefined
          : name === 'cineflow_generate_image' ? 'generation:image'
          : name === 'cineflow_submit_video_generation' ? 'generation:video'
          : name === 'cineflow_cancel_video_job' || name === 'cineflow_cancel_image_job' ? 'generation:cancel'
          : name === 'cineflow_get_video_job' || name === 'cineflow_list_video_jobs' || name === 'cineflow_get_image_job' || name === 'cineflow_list_image_jobs' || name === 'cineflow_estimate_generation_cost' || name === 'cineflow_list_available_models' ? 'generation:read'
          : name === 'cineflow_create_production' ? 'production:create'
          : name === 'cineflow_request_revision' || name === 'cineflow_decide_approval' ? 'production:control'
          : name === 'cineflow_list_pending_approvals' || name === 'cineflow_get_usage_summary' ? 'production:read'
          : name === 'cineflow_get_quality_status' ? 'quality:read'
          : name === 'cineflow_list_production_artifacts' || name === 'cineflow_get_artifact_download' ? 'artifact:read'
          : name === 'cineflow_get_production' || name === 'cineflow_list_productions' ? 'production:read'
          : name === 'cineflow_start_production' || name === 'cineflow_pause_production' || name === 'cineflow_resume_production' || name === 'cineflow_cancel_production' || name === 'cineflow_retry_production' ? 'production:control'
          : name === 'cineflow_list_project_assets' || name === 'cineflow_get_document' || name === 'cineflow_get_storyboard' || name === 'cineflow_get_timeline' || name === 'cineflow_list_characters' || name === 'cineflow_list_environments' ? 'studio:read'
          : name === 'cineflow_create_story_brief' || name === 'cineflow_generate_script' || name === 'cineflow_create_creative_blueprint' || name === 'cineflow_create_scene_plan' || name === 'cineflow_generate_storyboard' || name === 'cineflow_update_document' || name === 'cineflow_create_character' || name === 'cineflow_update_character' || name === 'cineflow_archive_character' || name === 'cineflow_create_environment' || name === 'cineflow_update_environment' || name === 'cineflow_archive_environment' || name === 'cineflow_update_storyboard' || name === 'cineflow_update_timeline' ? 'studio:write' : undefined;
        if (scopedAgentContext && !requiredScope) throw new Error(`MCP tool ${name} has no configured agent scope and is denied by default`);
        if (scopedAgentContext && !scopedAgentContext.key.scopes.includes(requiredScope as never)) {
          throw new Error(`agent key lacks scope ${requiredScope}`);
        }
        let value: unknown;
        if (name === 'cineflow_create_agent_key' || name === 'cineflow_list_agent_keys' || name === 'cineflow_revoke_agent_key') {
          if (!masterTokenAuthorized) throw new Error('agent key administration requires the CINEFLOW master MCP token');
          if (name === 'cineflow_create_agent_key') {
            const created = await agentApi.createAgentKey(organizationId, {
              keyId: String(args.keyId), label: String(args.label), scopes: (Array.isArray(args.scopes) ? args.scopes.map(String) : []) as never,
            });
            const { keyHash: _keyHash, ...publicKey } = created.key;
            value = { rawKey: created.rawKey, key: publicKey };
          } else if (name === 'cineflow_list_agent_keys') {
            const keys = await agentKeys.list(organizationId);
            value = keys.map(({ keyHash: _keyHash, ...key }) => key);
          } else {
            await agentKeys.revoke(organizationId, String(args.keyId));
            value = { keyId: String(args.keyId), status: 'REVOKED' };
          }
        } else if (name === 'cineflow_search_sound_effects') {
          if (organizationId !== sfxLibraryOrganizationId) throw new Error('The installed sound library is licensed to a different organization. Configure a separate licensed library for this organization.');
          const items = await searchLocalSoundEffects({
            libraryDirectory: sfxLibraryDirectory,
            query: String(args.query ?? ''),
            limit: Number(args.limit ?? 20),
          });
          value = {
            provider: 'local-library',
            items,
            note: 'Search results come only from the locally installed library. Sonniss bundle sounds are for synchronized project use and must never be redistributed as standalone files or used for AI training.',
          };
        } else if (name === 'cineflow_import_sound_effect') {
          if (organizationId !== sfxLibraryOrganizationId) throw new Error('The installed sound library is licensed to a different organization. Configure a separate licensed library for this organization.');
          value = await importLocalSoundEffect({
            libraryDirectory: sfxLibraryDirectory,
            assetDirectory: sfxDirectory,
            soundId: String(args.soundId ?? ''),
            startMs: Number(args.startMs),
            sceneId: args.sceneId === undefined ? undefined : String(args.sceneId),
          });
        } else if (name === 'cineflow_start_channel_research') {
          value = await channelIntelligence.start({ organizationId, userId, channelId: String(args.channelId), mode: String(args.mode) as 'new_channel'|'niche_review' });
        } else if (name === 'cineflow_collect_channel_evidence') {
          if (!youtubeData) throw new Error('YOUTUBE_DATA_API_KEY is not configured on the CINEFLOW server');
          const run = await channelIntelligence.getRun(organizationId, userId, String(args.researchRunId));
          if (!run) throw new Error('research run not found');
          const queries = (args.queries as string[]).slice(0, 5);
          const searches = await Promise.all(queries.map(query => youtubeData.searchVideos(query, { maxResults: 25, order: 'relevance' })));
          const videoIds = [...new Set(searches.flatMap(result => result.videoIds))];
          const videos = await youtubeData.getVideos(videoIds);
          const channelIds = [...new Set([...searches.flatMap(result => result.channelIds), ...videos.map(video => video.channelId)])];
          const channels = await youtubeData.getChannels(channelIds);
          if (!deepseek) throw new Error('DEEPSEEK_API_KEY is required to synthesize channel candidates from collected evidence.');
          const webResults = await Promise.all(queries.map(query => researchService.research(query)));
          const sourcePool: Array<{ id: string; sourceType: 'youtube_video'|'youtube_channel'|'web'; sourceUrl: string; observedAt: string; claim: string; metricName?: string; metricValue?: number }> = [];
          for (const video of videos) sourcePool.push({
            id: 'video:' + video.videoId, sourceType: 'youtube_video', sourceUrl: video.url, observedAt: video.collectedAt,
            claim: `Video title: ${video.title}. Channel: ${video.channelTitle}. Description: ${video.description.slice(0, 1200)}`,
            ...(video.viewCount !== undefined ? { metricName: 'public_view_count', metricValue: video.viewCount } : {}),
          });
          for (const channel of channels) sourcePool.push({
            id: 'channel:' + channel.channelId, sourceType: 'youtube_channel', sourceUrl: channel.url, observedAt: channel.collectedAt,
            claim: `Channel: ${channel.title}. Description: ${channel.description.slice(0, 1200)}. Public video count: ${channel.videoCount ?? 'not available'}.`,
            ...(channel.subscriberCount !== undefined ? { metricName: 'public_subscriber_count', metricValue: channel.subscriberCount } : {}),
          });
          for (const group of webResults) for (const source of group) {
            const item = source as { title?: string; url?: string; markdown?: string; description?: string; snippet?: string };
            if (!item.url || !/^https?:\/\//i.test(item.url)) continue;
            sourcePool.push({ id: 'web:' + sourcePool.length, sourceType: 'web', sourceUrl: item.url, observedAt: new Date().toISOString(), claim: `Title: ${item.title ?? 'Untitled'}. ${(item.markdown ?? item.description ?? item.snippet ?? '').slice(0, 1800)}` });
          }
          const uniqueSources = [...new Map(sourcePool.map(source => [source.sourceUrl, source])).values()].slice(0, 80);
          if (uniqueSources.length < 3) throw new Error('Not enough independent public sources were collected to synthesize a reliable niche report. Add more search queries or configure web research.');
          const schema = {
            type: 'object', additionalProperties: false, required: ['candidates'],
            properties: { candidates: { type: 'array', minItems: 1, maxItems: 5, items: {
              type: 'object', additionalProperties: false,
              required: ['niche','subNiche','audience','rationale','signals','evidenceSourceIds','risks','contentAngles'],
              properties: {
                niche: { type: 'string' }, subNiche: { type: 'string' }, audience: { type: 'string' }, rationale: { type: 'string' },
                signals: { type: 'object', additionalProperties: false, required: ['audienceDemand','competitorGap','momentum','engagement','monetizationFit','productionFeasibility'], properties: {
                  audienceDemand: { type: 'number' }, competitorGap: { type: 'number' }, momentum: { type: 'number' }, engagement: { type: 'number' }, monetizationFit: { type: 'number' }, productionFeasibility: { type: 'number' },
                } },
                evidenceSourceIds: { type: 'array', minItems: 1, items: { type: 'string' } },
                risks: { type: 'array', items: { type: 'string' } }, contentAngles: { type: 'array', items: { type: 'string' } },
              },
            } } },
          };
          const synthesis = await deepseek.complete({
            model: process.env.DEEPSEEK_MODEL ?? env.DEEPSEEK_MODEL ?? 'deepseek-chat',
            messages: [
              { role: 'system', content: 'You are CINEFLOW channel research analyst. Return only a valid JSON object with a top-level candidates array matching the requested schema. Recommend distinct, commercially viable YouTube niches using only supplied public evidence. Never invent metrics, sources, URLs or private analytics. Scores must be conservative and evidence-backed. Use evidenceSourceIds exactly as supplied. Human approval is required before changing a channel strategy.' },
              { role: 'user', content: `Research mode: ${run.mode}. Search queries: ${queries.join(' | ')}. Produce up to five genuinely distinct niche candidates. Assess demand, competitor gaps, momentum, engagement, monetization fit and production feasibility. Cite at least three source IDs per candidate where possible, spanning YouTube and independent web domains. Reflect weak evidence in scores and risks.\n\nSOURCES:\n${JSON.stringify(uniqueSources)}\n\nYOUTUBE SNAPSHOTS:\n${JSON.stringify({ searches, videos, channels })}` },
            ],
            temperature: 0.2, maxTokens: 7000, jsonSchema: schema,
          });
          const raw = synthesis.structured ?? JSON.parse(synthesis.text);
          const proposed = (raw as { candidates?: Array<Record<string, unknown>> }).candidates;
          if (!Array.isArray(proposed) || proposed.length === 0) throw new Error('The channel research model returned no candidate report.');
          const candidates = proposed.map(candidate => {
            const ids = Array.isArray(candidate.evidenceSourceIds) ? candidate.evidenceSourceIds.map(String) : [];
            const evidence = ids.map(id => uniqueSources.find(source => source.id === id)).filter((source): source is typeof uniqueSources[number] => Boolean(source));
            return nicheCandidateSchema.parse({ id: crypto.randomUUID(), niche: candidate.niche, subNiche: candidate.subNiche, audience: candidate.audience, rationale: candidate.rationale, signals: candidate.signals, evidence, risks: candidate.risks, contentAngles: candidate.contentAngles });
          });
          const rankedCandidates = await channelIntelligence.saveCandidates({ organizationId, userId, runId: run.id, candidates });
          value = { researchRunId: run.id, status: 'awaiting_approval', candidates: rankedCandidates, sourceCount: uniqueSources.length, quota: youtubeData.quota(), limitations: ['Competitor retention, impressions, revenue and traffic sources are private YouTube Analytics data and are not available here.','Candidate scores are model-assisted estimates based on public evidence, not guaranteed outcomes.'], approvalRequired: true };
        } else if (name === 'cineflow_get_channel_research') {
          value = await channelIntelligence.getRun(organizationId, userId, String(args.researchRunId));
        } else if (name === 'cineflow_submit_niche_candidates') {
          value = await channelIntelligence.saveCandidates({ organizationId, userId, runId: String(args.researchRunId), candidates: (args.candidates as unknown[]).map(candidate => nicheCandidateSchema.parse(candidate)) });
        } else if (name === 'cineflow_approve_niche_selection') {
          if (!masterTokenAuthorized) throw new Error('niche approval requires the CINEFLOW master MCP token');
          value = await channelIntelligence.approve({ organizationId, userId, runId: String(args.researchRunId), candidateId: String(args.candidateId) });
        } else if (name === 'cineflow_get_channel_strategies') {
          value = await channelIntelligence.listStrategies(organizationId, userId, String(args.channelId));
        } else if (name === 'cineflow_get_youtube_quota') {
          if (!youtubeData) throw new Error('YOUTUBE_DATA_API_KEY is not configured on the CINEFLOW server');
          value = youtubeData.quota();
        } else if (name === 'cineflow_youtube_market_intelligence') {
          if (!youtubeData) throw new Error('YOUTUBE_DATA_API_KEY is not configured on the CINEFLOW server');
          const query = String(args.query ?? '').trim();
          if (query.length < 2) throw new Error('A YouTube niche or competitor topic query is required.');
          const channelId = String(args.channelId ?? '').trim();
          const publishedAfter = new Date(Date.now() - 365 * 24 * 60 * 60 * 1000).toISOString();
          const searchQuotaRequired = channelId ? 300 : 200;
          if (youtubeData.quota().remaining < searchQuotaRequired) throw new Error('YouTube quota guard: this report needs at least ' + searchQuotaRequired + ' units for its search sample. Check the quota before retrying.');
          const searchResults = await Promise.all([
            youtubeData.searchVideos(query, { maxResults: 50, order: 'viewCount', publishedAfter }),
            youtubeData.searchVideos(query, { maxResults: 50, order: 'date', publishedAfter }),
            ...(channelId ? [youtubeData.searchVideos(query, { maxResults: 50, order: 'date', publishedAfter, channelId })] : []),
          ]);
          const videoIds = [...new Set(searchResults.flatMap(result => result.videoIds))];
          if (videoIds.length === 0) throw new Error('YouTube returned no videos for this query and time window.');
          const videos = await youtubeData.getVideos(videoIds);
          const channelIds = [...new Set([...searchResults.flatMap(result => result.channelIds), ...videos.map(video => video.channelId), ...(channelId ? [channelId] : [])])];
          const channels = await youtubeData.getChannels(channelIds);
          const commentLimit = Math.max(0, Math.min(10, Number(args.commentLimit ?? 5)));
          const ranked = analyzeOutliers(videos, channels);
          const commentVideoIds = [...new Set(ranked.slice(0, commentLimit).map(video => video.videoId))];
          const comments: YouTubeComment[] = [];
          const collectionWarnings: Array<{ videoId: string; reason: string }> = [];
          for (let commentIndex = 0; commentIndex < commentVideoIds.length; commentIndex++) {
            const videoId = commentVideoIds[commentIndex]!;
            if (youtubeData.quota().remaining < 1) {
              collectionWarnings.push({ videoId, reason: 'Comment collection stopped because the YouTube API quota budget was exhausted. Remaining videos were skipped.' });
              break;
            }
            try {
              const result = await youtubeData.getComments(videoId, { maxResults: 100 });
              comments.push(...result.comments);
            } catch (error) {
              collectionWarnings.push({ videoId, reason: error instanceof Error ? error.message : 'comments unavailable' });
            }
          }
          let sponsorResearch = [];
          try {
            const research = await researchService.research('brands, affiliate programs and products sponsoring or serving YouTube channels in the ' + query + ' niche');
            sponsorResearch = research.slice(0, 15).flatMap(source => {
              const item = source as { title?: string; url?: string; markdown?: string; description?: string; snippet?: string };
              return item.url ? [{ title: item.title ?? 'Unlabelled sponsor lead', url: item.url, snippet: (item.markdown ?? item.description ?? item.snippet ?? '').slice(0, 1200) }] : [];
            });
          } catch (error) {
            collectionWarnings.push({ videoId: 'sponsor-research', reason: error instanceof Error ? error.message : 'sponsor research unavailable' });
          }
          const queryKey = query.toLowerCase().replace(/\s+/g, ' ').trim() + ':last365d:viewcount+recent';
          const scopeChannel = channelId;
          const previousRows = await db.tx({ organizationId, userId }, async q => q<Array<{ snapshot: unknown }>>`
            SELECT snapshot FROM saas.youtube_market_snapshots
            WHERE organization_id = ${organizationId} AND query_key = ${queryKey} AND channel_id = ${scopeChannel}
            ORDER BY captured_at DESC LIMIT 1
          `);
          const previousSnapshot = previousRows[0]?.snapshot as YouTubeMarketSnapshot | undefined;
          const report = buildYoutubeMarketIntelligence({ query, videos, channels, comments, previousSnapshot, sponsorResearch, thumbnailObservations: Array.isArray(args.thumbnailObservations) ? args.thumbnailObservations as ThumbnailObservation[] : [] });
          await db.tx({ organizationId, userId }, q => q`
            INSERT INTO saas.youtube_market_snapshots (snapshot_id, organization_id, channel_id, query_key, snapshot, captured_at)
            VALUES (${crypto.randomUUID()}, ${organizationId}, ${scopeChannel}, ${queryKey}, ${q.json(report.snapshot)}, ${report.snapshot.capturedAt})
          `);
          value = { ...report, collectionWarnings, youtubeQuota: youtubeData.quota(), dataWindow: { publishedAfter, channelScope: channelId || 'niche-wide' }, thumbnailReview: { candidates: report.thumbnailResearch.candidates, instruction: 'Inspect the returned thumbnail URLs visually before describing composition. Submit labelled thumbnail observations on a later analysis run to compare winning patterns.' } };
        } else if (name === 'cineflow_research_topic') {
          const strategy = await requireApprovedChannelStrategy(organizationId, userId, String(args.channelId));
          const projectRecord = await repo.projects.get(organizationId, pid);
          if (!projectRecord || projectRecord.channelId !== String(args.channelId)) throw new Error('The selected project does not belong to the requested channel.');
          const requestedTopic = String(args.query ?? '').trim();
          if (!requestedTopic) throw new Error('A topic query is required.');
          const constrainedQuery = [requestedTopic, `Approved channel niche: ${strategy.niche}.`, `Approved sub-niche: ${strategy.subNiche}.`, `Target audience: ${strategy.audience}.`, 'Keep research within this approved niche. Do not propose a different niche or broaden the channel strategy.'].join(' ');
          const sources = await researchService.research(constrainedQuery);
          value = { sources };
          await studioBackend.handle({ organizationId, userId, action: 'documents/research', payload: { projectId: pid, content: value } });
        } else if (name === 'cineflow_create_story_brief' || name === 'cineflow_generate_script' || name === 'cineflow_create_creative_blueprint' || name === 'cineflow_create_scene_plan' || name === 'cineflow_generate_storyboard') {
          await requireApprovedProjectStrategy(organizationId, userId, pid);
          const kind = name === 'cineflow_create_story_brief' ? 'story_brief'
            : name === 'cineflow_generate_script' ? 'script'
            : name === 'cineflow_create_creative_blueprint' ? 'creative_blueprint'
            : name === 'cineflow_create_scene_plan' ? 'scene_plan' : 'storyboard';
          const documentType = kind === 'story_brief' ? 'creative_brief' : kind;
          value = await creativeService.generate(kind, { ...args, organizationId, projectId: pid });
          await studioBackend.handle({ organizationId, userId, action: 'documents/' + documentType, payload: { projectId: pid, content: value } });
        } else if (name === 'cineflow_get_document' || name === 'cineflow_update_document') {
          const documentType = String(args.documentType ?? '');
          const allowed = ['research','creative_brief','script','creative_blueprint','scene_plan','storyboard','timeline'];
          if (!allowed.includes(documentType)) throw new Error('unsupported document type');
          value = await studioBackend.handle({
            organizationId, userId, action: 'documents/' + documentType,
            payload: name === 'cineflow_update_document' ? { projectId: pid, content: args.content } : { projectId: pid },
          });
        } else if (name === 'cineflow_list_available_models') {
          value = {
            language: (process.env.DEEPSEEK_API_KEY ?? env.DEEPSEEK_API_KEY) ? [{ provider: 'deepseek', model: process.env.DEEPSEEK_MODEL ?? env.DEEPSEEK_MODEL ?? 'deepseek-chat' }] : [],
            image: byteplus ? [{ provider: 'byteplus', model: seedreamEndpoint }] : [],
            video: falVideo ? [
              { provider: 'fal', model: process.env.FAL_VIDEO_MODEL ?? env.FAL_VIDEO_MODEL ?? 'minimax/h3-max-turbo/image-to-video' },
              { provider: 'fal', model: process.env.FAL_TEXT_VIDEO_MODEL ?? env.FAL_TEXT_VIDEO_MODEL ?? 'minimax/h3-max-turbo/text-to-video' },
            ] : [],
          };
        } else if (name === 'cineflow_estimate_generation_cost') {
          const model = String(args.model ?? '');
          if (args.kind === 'image') {
            if (!byteplus || model !== seedreamEndpoint) throw new Error('requested image model is not configured');
            value = { provider: 'byteplus', model, estimatedCostUsd: Number(process.env.BYTEPLUS_SEEDREAM_ESTIMATED_COST_USD ?? env.BYTEPLUS_SEEDREAM_ESTIMATED_COST_USD ?? 0.045) };
          } else {
            if (!falVideo || !['minimax/h3-max-turbo/image-to-video','minimax/h3-max-turbo/text-to-video'].includes(model)) throw new Error('requested video model is not configured');
            value = { provider: 'fal', model, estimatedCostUsd: Number(args.durationSeconds ?? 5) * 0.015, billingUnit: 'second' };
          }
        } else if (name === 'cineflow_generate_image') {
          if (!byteplus) throw new Error('BytePlus Seedream is not configured on the CINEFLOW server');
          const created = await studioBackend.handle({
            organizationId, userId, action: 'images',
            payload: {
              projectId: pid, idempotencyKey: String(args.idempotencyKey),
              provider: 'byteplus', model: String(seedreamEndpoint),
              request: {
                prompt: String(args.prompt ?? ''),
                aspectRatio: args.aspectRatio as 'landscape'|'portrait'|'square'|undefined,
                resolution: String(args.resolution ?? '2k'),
                referenceImageUrls: Array.isArray(args.referenceImageUrls) ? args.referenceImageUrls.map(String) : [],
              },
              maxCostUsd: Number(args.maxCostUsd ?? 0.1),
            },
          });
          value = created;
        } else if (name === 'cineflow_list_image_jobs') {
          value = await imageGeneration.list(organizationId, pid);
        } else if (name === 'cineflow_list_project_assets') {
          value = await projectAssets.list(organizationId, pid);
        } else if (name === 'cineflow_get_image_job' || name === 'cineflow_cancel_image_job') {
          const jobId = String(args.jobId);
          value = name === 'cineflow_get_image_job' ? await imageGeneration.get(organizationId, jobId) : await imageGeneration.cancel(organizationId, jobId);
        } else if (name === 'cineflow_submit_video_generation') {
          if (!falVideo) throw new Error('FAL_KEY is not configured on the CINEFLOW server');
          const mode = String(args.mode) as 'text-to-video'|'image-to-video';
          const model = mode === 'text-to-video'
            ? (process.env.FAL_TEXT_VIDEO_MODEL ?? env.FAL_TEXT_VIDEO_MODEL ?? 'minimax/h3-max-turbo/text-to-video')
            : (process.env.FAL_VIDEO_MODEL ?? env.FAL_VIDEO_MODEL ?? 'minimax/h3-max-turbo/image-to-video');
          const created = await videoGeneration.submit({
            organizationId, projectId: pid, createdBy: userId,
            idempotencyKey: String(args.idempotencyKey), provider: 'fal', model,
            request: {
              mode, prompt: String(args.prompt ?? ''), durationSeconds: Number(args.durationSeconds),
              resolution: String(args.resolution ?? '768P'),
              ...(mode === 'image-to-video' ? { referenceImageUrls: [String(args.imageUrl ?? '')] } : {}),
            },
            maxCostUsd: Number(args.maxCostUsd ?? 0.1),
          });
          value = created.job;
        } else if (name === 'cineflow_list_video_jobs') {
          value = await videoGeneration.list(organizationId, pid);
        } else if (name === 'cineflow_get_video_job' || name === 'cineflow_cancel_video_job') {
          const jobId = String(args.jobId);
          if (name === 'cineflow_cancel_video_job') {
            value = await videoGeneration.cancel(organizationId, jobId);
          } else {
            const job = await videoGeneration.get(organizationId, jobId);
            if (job.status === 'succeeded' && job.providerJob?.outputUrl && !job.providerJob.assetId) {
              const asset = await projectAssets.ingestRemote({
                organizationId,
                projectId: job.projectId,
                createdBy: job.createdBy,
                provider: job.provider,
                providerAssetId: job.providerJob.providerJobId,
                sourceUrl: job.providerJob.outputUrl,
                assetType: 'video',
                mimeType: job.providerJob.mimeType ?? 'video/mp4',
                durationMs: job.providerJob.durationMs,
                width: job.providerJob.width,
                height: job.providerJob.height,
              });
              value = await videoGeneration.attachAsset(organizationId, jobId, asset.assetId);
            } else {
              value = job;
            }
          }
        } else if (name.startsWith('cineflow_create_character') || name.startsWith('cineflow_list_characters') || name.startsWith('cineflow_update_character') || name.startsWith('cineflow_archive_character')) {
          const action = name === 'cineflow_create_character' ? 'characters'
            : name === 'cineflow_list_characters' ? 'characters'
            : name === 'cineflow_update_character' ? 'characters/update' : 'characters/archive';
          value = await studioBackend.handle({ organizationId, userId, action, payload: args });
        } else if (name.startsWith('cineflow_create_environment') || name.startsWith('cineflow_list_environments') || name.startsWith('cineflow_update_environment') || name.startsWith('cineflow_archive_environment')) {
          const action = name === 'cineflow_create_environment' ? 'environments'
            : name === 'cineflow_list_environments' ? 'environments'
            : name === 'cineflow_update_environment' ? 'environments/update' : 'environments/archive';
          value = await studioBackend.handle({ organizationId, userId, action, payload: args });
        } else if (name === 'cineflow_get_storyboard' || name === 'cineflow_update_storyboard' || name === 'cineflow_get_timeline' || name === 'cineflow_update_timeline') {
          const type = name.includes('storyboard') ? 'storyboard' : 'timeline';
          value = await studioBackend.handle({
            organizationId, userId, action: 'documents/' + type,
            payload: name.startsWith('cineflow_update_') ? { projectId: pid, content: args.content } : { projectId: pid },
          });
        } else if (name === 'cineflow_request_revision') {
          value = await agentBackend.requestRevision(organizationId, String(args.productionId), String(args.reason), Array.isArray(args.sceneIds) ? args.sceneIds.map(String) : []);
        } else if (name === 'cineflow_list_pending_approvals') {
          value = await agentBackend.listPendingApprovals(organizationId);
        } else if (name === 'cineflow_decide_approval') {
          value = await agentBackend.decideApproval(
            organizationId,
            String(args.approvalId),
            String(args.decision) as 'APPROVED'|'REJECTED'|'REVISION_REQUESTED',
          );
        } else if (name === 'cineflow_get_usage_summary') {
          value = await agentBackend.usageSummary(organizationId);
        } else if (name === 'cineflow_create_production') {
          await requireApprovedChannelStrategy(organizationId, userId, String(args.channelId));
          value = await productionService.create({
            organizationId, userId, channelId: String(args.channelId), projectId: pid,
            topic: String(args.topic),
            workflow: args.llmProvider === 'ANTHROPIC' ? 'claude' : args.llmProvider === 'DEEPSEEK' ? 'deepseek' : args.llmProvider === 'OPENAI' ? 'openai' : 'standard',
            idempotencyKey: args.idempotencyKey ? String(args.idempotencyKey) : undefined,
          });
        } else if (name === 'cineflow_list_productions') {
          value = await productionService.list(organizationId, args.channelId ? String(args.channelId) : undefined, args.projectId ? String(args.projectId) : undefined);
        } else if (name === 'cineflow_get_quality_status') {
          const run = await productionService.get(organizationId, String(args.productionId));
          value = { productionId: run.productionId, status: run.status, currentStage: run.currentStage, qualityStatus: run.qualityStatus, stages: run.stages };
        } else if (name === 'cineflow_list_production_artifacts') {
          value = await productionService.artifactsFor(organizationId, String(args.productionId));
        } else if (name === 'cineflow_get_artifact_download') {
          value = await productionService.artifact(organizationId, String(args.artifactId));
        } else if (name === 'cineflow_get_production') {
          value = await productionService.get(organizationId, String(args.productionId));
        } else if (name === 'cineflow_start_production') {
          value = await productionService.start(organizationId, String(args.productionId), userId);
        } else if (name === 'cineflow_pause_production') {
          value = await productionService.pause(organizationId, String(args.productionId), userId);
        } else if (name === 'cineflow_resume_production') {
          value = await productionService.resume(organizationId, String(args.productionId), userId);
        } else if (name === 'cineflow_cancel_production') {
          value = await productionService.cancel(organizationId, String(args.productionId), userId, args.reason ? String(args.reason) : undefined);
        } else if (name === 'cineflow_retry_production') {
          value = await productionService.retry(organizationId, String(args.productionId), userId);
        } else {
          throw new Error('unknown CINEFLOW MCP tool: ' + name);
        }
        return { content: [{ type: 'text', text: JSON.stringify(value) }], structuredContent: value };
      };
      if (rpc.method === 'notifications/initialized' || rpc.method?.startsWith('notifications/')) {
        res.writeHead(202); res.end(); return;
      }
      try {
        const output = await result();
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ jsonrpc: '2.0', id, result: output }));
      } catch (error) {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ jsonrpc: '2.0', id, error: { code: -32000, message: error instanceof Error ? error.message : 'MCP request failed' } }));
      }
      return;
    }

    // Signed artifact endpoint (shared by web download + agent artifact:read).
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
  server.on('close', () => {
    void Promise.all([productionQueue?.close(), imageQueueTransport?.close(), db.end()]);
  });
  server.listen(port, () => console.log(`CineFlow platform server listening on :${port}`));
  return server;
}

if (import.meta.url === `file://${process.argv[1] ?? ''}`) {
  const port = Number(process.env.CINEFLOW_PORT ?? 8080);
  startServer(port);
}
