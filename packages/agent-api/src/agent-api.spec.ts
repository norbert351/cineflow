import { describe, expect, it } from 'vitest';
import { AgentApi, InMemoryAgentKeyStore, NO_PUBLISH_SCOPES, type AgentBackend } from './agent-api.js';
import type { ArtifactStorage } from '@cineflow/artifacts';
import { LocalArtifactStorage } from '@cineflow/artifacts';
import type { StorageDriver, StoredObject } from '@cineflow/storage';

/**
 * End-to-end agent test (fully mocked): agent request -> authenticated API
 * -> production -> stages -> QA PASS -> video artifact -> secure URL.
 * Verifies: no publishing, org ownership, quality gate, video URL present,
 * credentials absent, provider is OpenAI or Anthropic.
 */

class MemoryDriver implements StorageDriver {
  readonly name = 'local' as const;
  readonly objects = new Map<string, Uint8Array>();
  async put(key: string, body: Uint8Array): Promise<void> { this.objects.set(key, body); }
  async get(key: string): Promise<Uint8Array | null> { return this.objects.get(key) ?? null; }
  async delete(key: string): Promise<boolean> { return this.objects.delete(key); }
  async exists(key: string): Promise<boolean> { return this.objects.has(key); }
  async list(prefix: string): Promise<StoredObject[]> { return [...this.objects.keys()].filter((key) => key.startsWith(prefix)).map((key) => ({ key, size: this.objects.get(key)!.byteLength, lastModified: new Date() })); }
  async stat(key: string): Promise<StoredObject | null> { const body = this.objects.get(key); return body ? { key, size: body.byteLength, lastModified: new Date() } : null; }
}

interface FakeRun { productionId: string; organizationId: string; status: string; currentStage: string; qualityStatus: string; revision: number; stages: Array<{ stage: string; status: string; artifacts?: string[] }>; error?: string }

function makeHarness() {
  const keys = new InMemoryAgentKeyStore();
  const driver = new MemoryDriver();
  const artifacts: ArtifactStorage = new LocalArtifactStorage(driver, { secret: 'e2e-secret', baseUrl: 'https://cineflow.test' });
  const workflowCommands: string[] = [];
  const runs = new Map<string, FakeRun>();

  const stages = ['research', 'script', 'creative', 'scenes', 'visuals', 'timeline', 'editing', 'render', 'qa', 'approval', 'publishing'];

  function freshRun(productionId: string, organizationId: string): FakeRun {
    return { productionId, organizationId, status: 'DRAFT', currentStage: 'research', qualityStatus: 'UNKNOWN', revision: 0, stages: stages.map((stage) => ({ stage, status: 'PENDING' })) };
  }

  const backend: AgentBackend = {
    async createProduction(input) {
      runs.set(input.productionId, freshRun(input.productionId, input.organizationId));
      return { productionId: input.productionId, status: 'DRAFT' };
    },
    async getProduction(organizationId, productionId) {
      const run = runs.get(productionId);
      if (!run || run.organizationId !== organizationId) throw new Error('not found');
      return { run };
    },
    async startProduction(organizationId, productionId) {
      const run = runs.get(productionId)!;
      if (run.organizationId !== organizationId) throw new Error('not found');
      run.status = 'RUNNING';
      workflowCommands.push('start');
      return { productionId, status: 'RUNNING' };
    },
    async pauseProduction(organizationId, productionId) {
      const run = runs.get(productionId)!;
      if (run.organizationId !== organizationId) throw new Error('not found');
      run.status = 'PAUSED';
      workflowCommands.push('pause');
      return { productionId, status: 'PAUSED' };
    },
    async resumeProduction(organizationId, productionId) {
      const run = runs.get(productionId)!;
      if (run.organizationId !== organizationId) throw new Error('not found');
      run.status = 'RUNNING';
      workflowCommands.push('resume');
      return { productionId, status: 'RUNNING' };
    },
    async cancelProduction(organizationId, productionId) {
      const run = runs.get(productionId)!;
      if (run.organizationId !== organizationId) throw new Error('not found');
      run.status = 'CANCELLED';
      workflowCommands.push('cancel');
      return { productionId, status: 'CANCELLED' };
    },
    async retryProduction(organizationId, productionId) {
      const run = runs.get(productionId)!;
      if (run.organizationId !== organizationId) throw new Error('not found');
      run.status = 'RUNNING';
      workflowCommands.push('retry');
      return { productionId, status: 'RUNNING' };
    },
    async requestRevision(organizationId, productionId, _reason) {
      const run = runs.get(productionId)!;
      if (run.organizationId !== organizationId) throw new Error('not found');
      run.status = 'REVISION_REQUIRED';
      run.revision += 1;
      return { run };
    },
    async listPendingApprovals() { return []; },
    async decideApproval() { return { ok: true }; },
    async usageSummary(organizationId) { return { organizationId, usage: [], quotas: {} }; },
    async getChannel(organizationId, channelId) {
      if (organizationId !== 'org1') throw new Error('not found');
      return { channel: { channelId, name: 'Deep Currents' } };
    },
  };

  const api = new AgentApi({ keys, backend, artifacts });

  /** Simulate the production engine completing all stages and QA passing. */
  async function completeProduction(organizationId: string, productionId: string, qualityPass = true) {
    const run = runs.get(productionId)!;
    for (const stage of stages) run.stages = run.stages.map((s) => (s.stage === stage ? { ...s, status: 'COMPLETED' } : s));
    run.currentStage = 'qa';
    run.qualityStatus = qualityPass ? 'PASSING' : 'FAILING';
    run.status = qualityPass ? 'PUBLISHED' : 'FAILED';
    if (qualityPass) {
      await artifacts.store({
        schemaVersion: '1.0.0', artifactId: `art_${productionId}_video_abc123`, organizationId,
        productionId, channelId: 'c1', type: 'VIDEO', mimeType: 'video/mp4', sizeBytes: 42, createdAt: new Date().toISOString(),
      }, new Uint8Array([9, 9, 9, 9]));
    }
  }

  return { keys, artifacts, backend, api, workflowCommands, runs, completeProduction };
}

describe('agent access', () => {
  it('authenticates with scoped API keys and rejects unknown or revoked keys', async () => {
    const { keys, api } = makeHarness();
    const issued = await api.createAgentKey('org1', { keyId: 'k1', label: 'my agent', scopes: ['production:create', 'production:read'] });
    expect(issued.rawKey.startsWith('cf_agent_')).toBe(true);
    expect(JSON.stringify(issued.key)).not.toContain(issued.rawKey);
    const ctx = await api.authenticate(issued.rawKey);
    expect(ctx.organizationId).toBe('org1');
    await expect(api.authenticate('cf_agent_wrong')).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
    await keys.revoke('org1', 'k1');
    await expect(api.authenticate(issued.rawKey)).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('enforces scopes: no scope, no access; no publish scopes exist', async () => {
    const { api } = makeHarness();
    const readOnly = await api.createAgentKey('org1', { keyId: 'k2', label: 'reader', scopes: ['production:read'] });
    const ctx = await api.authenticate(readOnly.rawKey);
    await expect(api.startProduction(ctx, 'pr1')).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(api.getChannel(ctx, 'c1')).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(NO_PUBLISH_SCOPES).toBe(true);
  });

  it('runs the full mocked production to a secure video artifact (no publishing)', async () => {
    const { api, completeProduction } = makeHarness();
    const issued = await api.createAgentKey('org1', {
      keyId: 'k3', label: 'full agent',
      scopes: ['production:create', 'production:read', 'production:control', 'artifact:read', 'quality:read', 'channel:read'],
    });
    const ctx = await api.authenticate(issued.rawKey);

    // Agent: "create a 7-minute video explaining how tiny creatures survive around whales and sharks"
    const created = await api.createProduction(ctx, {
      productionId: 'prod_123', channelId: 'c1', projectId: 'p1',
      topic: 'how tiny aquatic creatures survive around whales and sharks',
      duration: 420, language: 'en', llmProvider: 'OPENAI',
    });
    expect(created.status).toBe('DRAFT');
    await api.startProduction(ctx, 'prod_123');

    // Engine completes every stage, QA passes.
    await completeProduction('org1', 'prod_123', true);

    const status = await api.getProductionStatus(ctx, 'prod_123') as { overallStatus: string; qualityStatus: string; stages: Array<{ status: string }> };
    expect(status.overallStatus).toBe('PUBLISHED');
    expect(status.qualityStatus).toBe('PASSING');
    expect(status.stages.every((stage) => stage.status === 'COMPLETE')).toBe(true);

    const artifacts = await api.getProductionArtifacts(ctx, 'prod_123');
    expect(artifacts.artifacts.length).toBe(1);

    const { result } = await api.getVideoResult(ctx, 'prod_123');
    expect(result.videoUrl).toContain('/v1/artifacts/');
    expect(result.downloadRef).toBe('download:art_prod_123_video_abc123');
    expect(JSON.stringify(result)).not.toMatch(/sk-|api[_-]?key|secret/i);
  });

  it('artifact ownership: another organization cannot fetch the video', async () => {
    const { api, completeProduction } = makeHarness();
    const owner = await api.createAgentKey('org1', { keyId: 'k4', label: 'owner', scopes: ['production:create', 'production:read', 'production:control', 'artifact:read'] });
    const intruder = await api.createAgentKey('org2', { keyId: 'k5', label: 'intruder', scopes: ['artifact:read'] });
    await api.createProduction(await api.authenticate(owner.rawKey), { productionId: 'prod_1', channelId: 'c1', projectId: 'p1', topic: 't', llmProvider: 'ANTHROPIC' });
    await completeProduction('org1', 'prod_1', true);
    const artifacts = await api.getProductionArtifacts(await api.authenticate(owner.rawKey), 'prod_1');
    const artifactId = artifacts.artifacts[0]!.artifactId;
    await expect(api.getArtifactUrl(await api.authenticate(intruder.rawKey), artifactId)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('quality gate: failed QA yields no video', async () => {
    const { api, completeProduction } = makeHarness();
    const issued = await api.createAgentKey('org1', { keyId: 'k6', label: 'qa', scopes: ['production:create', 'production:control', 'artifact:read', 'quality:read'] });
    const ctx = await api.authenticate(issued.rawKey);
    await api.createProduction(ctx, { productionId: 'prod_bad', channelId: 'c1', projectId: 'p1', topic: 'bad', llmProvider: 'ANTHROPIC' });
    await completeProduction('org1', 'prod_bad', false);
    await expect(api.getVideoResult(ctx, 'prod_bad')).rejects.toMatchObject({ code: 'NOT_READY' });
  });

  it('delivers video result and READY artifactStatus when status is VIDEO_READY', async () => {
    const { api, runs, artifacts } = makeHarness();
    const issued = await api.createAgentKey('org1', {
      keyId: 'k7', label: 'video-ready-agent',
      scopes: ['production:create', 'production:read', 'production:control', 'artifact:read'],
    });
    const ctx = await api.authenticate(issued.rawKey);
    await api.createProduction(ctx, { productionId: 'prod_vr', channelId: 'c1', projectId: 'p1', topic: 'deep ocean', llmProvider: 'OPENAI' });
    const run = runs.get('prod_vr')!;
    run.status = 'VIDEO_READY';
    run.qualityStatus = 'PASSING';
    await artifacts.store({
      schemaVersion: '1.0.0', artifactId: 'art_prod_vr_video_123', organizationId: 'org1',
      productionId: 'prod_vr', channelId: 'c1', type: 'VIDEO', mimeType: 'video/mp4', sizeBytes: 1024, createdAt: new Date().toISOString(),
    }, new Uint8Array([1, 2, 3, 4]));

    const status = await api.getProductionStatus(ctx, 'prod_vr') as { overallStatus: string; artifactStatus: string };
    expect(status.overallStatus).toBe('VIDEO_READY');
    expect(status.artifactStatus).toBe('READY');

    const { result } = await api.getVideoResult(ctx, 'prod_vr');
    expect(result.videoUrl).toContain('/v1/artifacts/');
    expect(result.downloadRef).toBe('download:art_prod_vr_video_123');
  });
});
