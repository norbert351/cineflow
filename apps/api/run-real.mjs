#!/usr/bin/env node
/**
 * Phase 17 REAL production run through the platform.
 *
 * Boots the platform composition, seeds identity/channel/project, creates and
 * starts a REAL production ("Why Humans Could Never Live Like Sharks"), runs
 * the REAL CineFlow engine (LLM → Voicebox → Pexels → ffmpeg → Video QA),
 * waits for VIDEO_READY, stores the REAL MP4 artifact, and retrieves it via
 * BOTH the signed URL (web) and the Agent API path. Then proves restart
 * recovery with a fresh DB connection.
 *
 *   node apps/api/run-real.mjs
 */
import { mkdirSync } from 'node:fs';
import { LocalStorageDriver } from '/home/ubuntu/cineflow/packages/storage/dist/index.js';
import { ControlPlane, InMemoryStatusStream, TokenBucketRateLimiter } from '/home/ubuntu/cineflow/packages/control-plane/dist/index.js';
import { AgentApi } from '/home/ubuntu/cineflow/packages/agent-api/dist/index.js';
import { Database, PostgresRepositories, ArtifactStore, ProductionService, PostgresAgentKeyStore, generateAgentKey, generateSigningSecret } from '/home/ubuntu/cineflow/packages/platform/dist/index.js';
import { runCineFlowPipeline } from '/home/ubuntu/cineflow/apps/workers/engine.mjs';

mkdirSync('/tmp/cineflow-artifacts', { recursive: true });

const db = new Database({ host: '127.0.0.1', port: 5434, database: 'cineflow', user: 'cineflow_app', password: 'cineflow_app_2026' });
const repo = new PostgresRepositories(db);
const agentKeys = new PostgresAgentKeyStore(db);
const storage = new LocalStorageDriver('/tmp/cineflow-artifacts');
const signSecret = generateSigningSecret();
const artifacts = new ArtifactStore(db, storage, { bucket: 'private', signingSecret: signSecret, baseUrl: 'http://127.0.0.1:8080' });

const permission = { can: () => true };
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
  engine: { run: (organizationId, productionId) => runCineFlowPipeline({ db, repositories: repo, artifacts, organizationId, productionId }) },
});

const stamp = Date.now().toString(36);
const orgId = `real-org-${stamp}`;
const userId = `real-user-${stamp}`;
const channelId = `real-ch-${stamp}`;
const projectId = `real-pj-${stamp}`;

// Seed identity + channel + project.
await repo.users.create({ schemaVersion: '1.0.0', userId, email: `real-${stamp}@cineflow.test`, displayName: 'Real Runner', accountStatus: 'ACTIVE', createdAt: new Date().toISOString() });
await repo.organizations.create({ schemaVersion: '1.0.0', organizationId: orgId, name: 'Real Production Org', ownerUserId: userId, createdAt: new Date().toISOString(), status: 'ACTIVE' });
await repo.memberships.add({ organizationId: orgId, userId, role: 'OWNER', joinedAt: new Date().toISOString() });
await repo.channels.create({
  schemaVersion: '1.0.0', channelId, organizationId: orgId, name: 'Deep Currents', niche: 'documentary',
  language: 'en', audience: 'General YouTube', status: 'ACTIVE', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
});
await db.tx({ organizationId: orgId }, (q) =>
  q`INSERT INTO channel_voice_profiles (organization_id, channel_id, voice_profile) VALUES (${orgId}, ${channelId}, ${JSON.stringify({
    voiceCharacter: 'deep, mature, calm, authoritative, cinematic', delivery: 'measured documentary narration',
    energy: 'low-to-medium', emotion: 'controlled curiosity', pace: 'deliberate', authority: 'high', warmth: 'moderate',
    drama: 'subtle', pauseStyle: 'natural strategic pauses', avoid: ['cheerful commercial voice', 'exaggerated enthusiasm', 'robotic cadence', 'childish tone', 'overly dramatic trailer voice'],
  })}) ON CONFLICT (organization_id, channel_id) DO UPDATE SET voice_profile = EXCLUDED.voice_profile`);
await db.tx({ organizationId: orgId }, (q) =>
  q`INSERT INTO channel_editorial_profiles (organization_id, channel_id, editorial_style) VALUES (${orgId}, ${channelId}, ${JSON.stringify({
    visualLanguage: 'cinematic documentary', pacingStyle: 'measured', cutStyle: 'motivated', transitionStyle: 'natural',
    motionStyle: 'purposeful', captionStyle: 'clean', musicStyle: 'supportive', sfxStyle: 'subtle', colorStyle: 'cinematic',
    narrationStyle: 'measured documentary', openingStyle: 'curiosity hook', endingStyle: 'earned payoff',
    visualDensity: 'balanced', assetReuseLimit: 1, preferredVisualTypes: ['stock-video', 'macro-footage', 'scientific-diagram', 'infographic', 'comparison-visual'],
  })}) ON CONFLICT (organization_id, channel_id) DO UPDATE SET editorial_style = EXCLUDED.editorial_style`);

await repo.projects.create({ schemaVersion: '1.0.0', projectId, organizationId: orgId, channelId, name: 'Phase 17 Real Run', kind: 'BATCH', status: 'ACTIVE', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() });

// Create + start the real production.
console.log('Creating real production...');
const created = await productionService.create({
  organizationId: orgId, userId, channelId, projectId,
  topic: 'Why Humans Could Never Live Like Sharks',
  duration: '60-90 seconds', audience: 'General YouTube audience',
  instructions: 'Make it cinematic, mysterious and scientifically accurate.',
  idempotencyKey: `real-idem-${stamp}`,
});
console.log('Created:', created.productionId);
await productionService.start(orgId, created.productionId, userId);
console.log('Started. Running the real CineFlow engine (LLM→Voicebox→Pexels→ffmpeg→QA)... This takes several minutes on the VM.');

// ---- WAIT for the engine to reach a terminal state (do NOT close DB early). ----
const terminal = new Set(['VIDEO_READY', 'FAILED', 'REVISION_REQUIRED', 'CANCELLED']);
const deadline = Date.now() + 40 * 60 * 1000;
let run;
while (Date.now() < deadline) {
  run = await productionService.get(orgId, created.productionId);
  if (terminal.has(run.status)) break;
  await new Promise((r) => setTimeout(r, 5000));
}
if (!run || !terminal.has(run.status)) {
  console.error('TIMEOUT waiting for engine to finish; last status:', run?.status);
  process.exit(2);
}
console.log('Final status:', run.status, '| error:', run.error_message ?? 'none');

// ---- Persisted stage + event history. ----
const stages = await repo.stages.list(orgId, created.productionId);
const events = await repo.events.list(orgId, created.productionId);
console.log('Persisted stages:', stages.length);

// ---- Store agent key and authenticate via Agent API. ----
const agentKey = generateAgentKey('cf_');
const rawKey = agentKey.rawKey;
await agentKeys.create({
  schemaVersion: '1.0.0', keyId: `real-key-${stamp}`, organizationId: orgId, label: 'Real Agent',
  keyHash: agentKey.keyHash, scopes: ['production:create', 'production:read', 'production:control', 'artifact:read', 'quality:read', 'channel:read'],
  status: 'ACTIVE', createdAt: new Date().toISOString(),
});
const agentBackend = {
  createProduction: (input) => productionService.create({ organizationId: input.organizationId, userId, channelId: input.channelId, projectId: input.projectId, topic: input.topic }),
  getProduction: (o, p) => productionService.get(o, p),
  startProduction: (o, p) => productionService.start(o, p, userId),
  pauseProduction: (o, p) => productionService.pause(o, p, userId),
  resumeProduction: (o, p) => productionService.resume(o, p, userId),
  cancelProduction: (o, p) => productionService.cancel(o, p, userId),
  retryProduction: (o, p) => productionService.retry(o, p, userId),
  requestRevision: async () => ({}), listPendingApprovals: async () => [], decideApproval: async () => ({}),
  usageSummary: async () => ({}), getChannel: (o, c) => repo.channels.get(o, c),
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

// ---- Final report. ----
const videoArtifact = (await productionService.artifactsFor(orgId, created.productionId)).find((a) => a.artifactType === 'video');
const qaArtifact = (await productionService.artifactsFor(orgId, created.productionId)).find((a) => a.artifactType === 'qa_report');
const editorialArtifact = (await productionService.artifactsFor(orgId, created.productionId)).find((a) => a.artifactType === 'editorial_report');
const signedVideo = videoArtifact ? await artifacts.signedUrl(orgId, videoArtifact.artifactId) : undefined;
const qaRaw = qaArtifact ? await artifacts.readBytes(orgId, qaArtifact.artifactId) : undefined;
const qaParsed = qaRaw ? JSON.parse(new TextDecoder().decode(qaRaw)) : null;
const report = {
  productionId: created.productionId,
  organizationId: orgId,
  status: run.status,
  error: run.error_message ?? undefined,
  probe: null,
  qaScores: null,
  artifacts: {
    video: videoArtifact ? { artifactId: videoArtifact.artifactId, format: videoArtifact.format, sizeBytes: videoArtifact.sizeBytes, durationMs: videoArtifact.durationMs, resolution: videoArtifact.resolution, checksum: videoArtifact.checksum } : null,
    qa: qaArtifact ? { artifactId: qaArtifact.artifactId } : null,
    editorial: editorialArtifact ? { artifactId: editorialArtifact.artifactId } : null,
  },
  webSignedUrl: signedVideo ? signedVideo.url : null,
  agentKey: rawKey,
  agentKeyHash: agentKey.keyHash,
  stages,
  events: events.map((e) => ({ event: e.event, stage: e.stage })),
};
console.log('\n========== REAL PRODUCTION REPORT ==========');
console.log(JSON.stringify(report, null, 2));

// ---- Agent retrieval uses the same signed URL (artifact:read path). ----
if (signedVideo && videoArtifact) {
  const ctx = await agentApi.authenticate(rawKey);
  const agentResolved = await agentApi.getArtifactUrl(ctx, videoArtifact.artifactId);
  console.log('\nAgent authenticated as org:', ctx.organizationId);
  console.log('Agent artifact URL:', JSON.stringify(agentResolved));
}

// ---- Cross-tenant access must FAIL (security). ----
try {
  await productionService.get('other-org', created.productionId);
  console.log('SECURITY: FAIL — cross-tenant production read succeeded (should be blocked)');
} catch {
  console.log('SECURITY: OK — cross-tenant production read blocked');
}

// ---- RESTART RECOVERY: fresh DB connection + fresh repo/service, same rows. ----
console.log('\n===== RESTART TEST =====');
const db2 = new Database({ host: '127.0.0.1', port: 5434, database: 'cineflow', user: 'cineflow_app', password: 'cineflow_app_2026' });
const repo2 = new PostgresRepositories(db2);
const storage2 = new LocalStorageDriver('/tmp/cineflow-artifacts');
const artifacts2 = new ArtifactStore(db2, storage2, { bucket: 'private', signingSecret: signSecret, baseUrl: 'http://127.0.0.1:8080' });
const productionService2 = new ProductionService({
  controlPlane, repositories: repo2, artifacts: artifacts2,
  engine: { run: async () => {} },
});
const r2 = await productionService2.get(orgId, created.productionId);
const stages2 = await repo2.stages.list(orgId, created.productionId);
const vid2 = videoArtifact ? await productionService2.artifact(orgId, videoArtifact.artifactId) : undefined;
const signed2 = videoArtifact ? await artifacts2.signedUrl(orgId, videoArtifact.artifactId) : undefined;
console.log('Restart get status:', r2.status, '| stage count:', stages2.length, '| video art:', vid2?.record.artifactId ?? 'n/a');
console.log('Restart signed URL resolved:', signed2 ? signed2.url : 'n/a');
const reToken = signed2 ? new URL(signed2.url).searchParams.get('token') : undefined;
const reBytes = reToken ? await artifacts2.resolveSignedToken(reToken) : undefined;
console.log('Restart signed URL bytes:', reBytes ? reBytes.bytes.length : 0);
await db2.end();

await db.end();
console.log('\nDONE');
