/**
 * Dedicated BullMQ consumer for long-running CINEFLOW production jobs.
 *
 * Run with: node apps/workers/production-worker.ts
 * The API process only enqueues jobs. This process owns execution and can be
 * scaled/restarted independently without coupling render work to HTTP uptime.
 */
import { readFileSync } from 'node:fs';
import { Worker } from 'bullmq';
import { BytePlusProvider } from '@cineflow/providers';
import { ImageGenerationWorker, type ImageGenerationStore } from '@cineflow/media-generation';
import { PostgresImageGenerationStore } from './generation-stores.mjs';
import { LocalStorageDriver } from '@cineflow/storage';
import { Database, PostgresRepositories, ArtifactStore, generateSigningSecret } from '@cineflow/platform';

function loadLocalEnv(): void {
  try {
    const source = readFileSync(new URL('../../.env', import.meta.url), 'utf8');
    for (const line of source.split(/\r?\n/)) {
      const match = line.match(/^([A-Z0-9_]+)=(.*)$/);
      if (match && process.env[match[1]!] === undefined) process.env[match[1]!] = match[2]!;
    }
  } catch {
    // Environment variables are supplied by the process manager in production.
  }
}

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required by the production worker`);
  return value;
}

function redisConnectionFromUrl(value: string) {
  const url = new URL(value);
  if (url.protocol !== 'redis:' && url.protocol !== 'rediss:') {
    throw new Error('REDIS_URL must use redis:// or rediss://');
  }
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

loadLocalEnv();

const production = process.env.NODE_ENV === 'production';
const db = new Database({
  host: production ? required('CINEFLOW_PG_HOST') : process.env.CINEFLOW_PG_HOST ?? '127.0.0.1',
  port: Number(process.env.CINEFLOW_PG_PORT ?? 5434),
  database: production ? required('CINEFLOW_PG_DATABASE') : process.env.CINEFLOW_PG_DATABASE ?? 'cineflow',
  user: production ? required('CINEFLOW_PG_USER') : process.env.CINEFLOW_PG_USER ?? 'cineflow_app',
  password: production ? required('CINEFLOW_PG_PASSWORD') : process.env.CINEFLOW_PG_PASSWORD ?? 'cineflow_app_2026',
  max: Math.max(1, Math.min(4, Number(process.env.CINEFLOW_PG_POOL_MAX ?? 2))),
  ssl: process.env.CINEFLOW_PG_SSL === 'true' ? 'require' : undefined,
});
const repositories = new PostgresRepositories(db);
const storage = new LocalStorageDriver(process.env.CINEFLOW_STORAGE_DIR ?? './var/artifacts');
const signingSecret = production ? required('CINEFLOW_SIGNING_SECRET') : process.env.CINEFLOW_SIGNING_SECRET ?? generateSigningSecret();
const artifacts = new ArtifactStore(db, storage, {
  bucket: 'private',
  signingSecret,
  baseUrl: process.env.CINEFLOW_PUBLIC_URL ?? 'http://127.0.0.1:8080',
});

const redisUrl = required('REDIS_URL');
const connection = redisConnectionFromUrl(redisUrl);
const worker = new Worker('cineflow-production', async (job) => {
  const data = job.data as { organizationId?: string; productionId?: string };
  if (!data.organizationId || !data.productionId) {
    throw new Error('production queue payload is missing organizationId or productionId');
  }
  const { runCineFlowPipeline } = await import('./engine.mjs') as {
    runCineFlowPipeline: (args: {
      db: Database;
      repositories: PostgresRepositories;
      artifacts: ArtifactStore;
      organizationId: string;
      productionId: string;
    }) => Promise<unknown>;
  };
  await runCineFlowPipeline({
    db,
    repositories,
    artifacts,
    organizationId: data.organizationId,
    productionId: data.productionId,
  });
}, {
  connection,
  concurrency: Math.max(1, Math.min(2, Number(process.env.CINEFLOW_PRODUCTION_CONCURRENCY ?? 1))),
  lockDuration: 60 * 60 * 1000,
  stalledInterval: 30_000,
});

const imageApiKey = process.env.BYTEPLUS_API_KEY;
const imageModel = process.env.BYTEPLUS_SEEDREAM_MODEL;
const imageProvider = imageApiKey && imageModel
  ? new BytePlusProvider({
      apiKey: imageApiKey,
      model: imageModel,
      baseUrl: process.env.BYTEPLUS_BASE_URL,
    })
  : undefined;
const imageStore = new PostgresImageGenerationStore(db) as ImageGenerationStore;
const imageGenerationWorker = new ImageGenerationWorker(imageStore, {
  get: (providerId: string) => {
    if (providerId !== 'byteplus' || !imageProvider) {
      throw new Error('BytePlus Seedream is not configured on the CINEFLOW worker');
    }
    return imageProvider;
  },
});
const imageQueueWorker = new Worker('cineflow-image-generation', async (job) => {
  const data = job.data as { organizationId?: string; jobId?: string };
  if (!data.organizationId || !data.jobId) {
    throw new Error('image generation queue payload is missing organizationId or jobId');
  }
  await imageGenerationWorker.process(data.organizationId, data.jobId);
}, {
  connection: redisConnectionFromUrl(redisUrl),
  concurrency: Math.max(1, Math.min(2, Number(process.env.CINEFLOW_IMAGE_CONCURRENCY ?? 1))),
  lockDuration: 10 * 60 * 1000,
  stalledInterval: 30_000,
});

imageQueueWorker.on('ready', () => console.info('CINEFLOW image generation worker ready'));
imageQueueWorker.on('error', (error) => console.error('CINEFLOW image generation worker error', error));

worker.on('ready', () => console.info('CINEFLOW production worker ready'));
worker.on('error', (error) => console.error('CINEFLOW production worker error', error));
worker.on('failed', (job, error) => {
  console.error('CINEFLOW production job failed', { jobId: job?.id, error: error.message });
  if (!job || job.attemptsMade < Number(job.opts.attempts ?? 1)) return;
  const data = job.data as { organizationId?: string; productionId?: string };
  if (data.organizationId && data.productionId) {
    void repositories.runs.markFailed(data.organizationId, data.productionId, error.message)
      .catch((failure) => console.error('Could not persist terminal production failure', failure));
  }
});

let closing = false;
async function shutdown(signal: string): Promise<void> {
  if (closing) return;
  closing = true;
  console.info(`CINEFLOW production worker received ${signal}, draining jobs`);
  try {
    await Promise.all([worker.close(), imageQueueWorker.close()]);
    await db.end();
    process.exitCode = 0;
  } catch (error) {
    console.error('CINEFLOW worker shutdown failed', error);
    process.exitCode = 1;
  }
}
process.once('SIGTERM', () => { void shutdown('SIGTERM'); });
process.once('SIGINT', () => { void shutdown('SIGINT'); });
