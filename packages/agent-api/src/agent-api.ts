import { createHash, randomBytes } from 'node:crypto';
import type { AgentKey, AgentScope, ArtifactRecord, VideoResult } from '@cineflow/shared';
import { agentKeySchema, agentProductionStatusSchema, videoResultSchema } from '@cineflow/shared';
import type { ArtifactStorage } from '@cineflow/artifacts';

/**
 * Agent API (Agent access). External agents authenticate with scoped API
 * keys; the raw key is returned once and only its hash is stored. Agents
 * get typed tools over the SAME ControlPlane the web uses: no database,
 * no shell, no FFmpeg, no credentials. There are NO publishing tools or
 * scopes: CineFlow never publishes user videos.
 */

export class AgentApiError extends Error {
  readonly code: string;
  readonly retryable: boolean;
  constructor(code: string, message: string, retryable = false) {
    super(message);
    this.code = code;
    this.retryable = retryable;
  }
}

export interface AgentKeyStore {
  create(key: AgentKey): Promise<AgentKey>;
  getByHash(keyHash: string): Promise<AgentKey | undefined>;
  list(organizationId: string): Promise<AgentKey[]>;
  revoke(organizationId: string, keyId: string): Promise<void>;
}

export class InMemoryAgentKeyStore implements AgentKeyStore {
  private readonly keys = new Map<string, AgentKey>();
  private readonly byHash = new Map<string, string>();

  async create(key: AgentKey): Promise<AgentKey> {
    const parsed = agentKeySchema.parse(key);
    this.keys.set(parsed.keyId, structuredClone(parsed));
    this.byHash.set(parsed.keyHash, parsed.keyId);
    return structuredClone(parsed);
  }

  async getByHash(keyHash: string): Promise<AgentKey | undefined> {
    const keyId = this.byHash.get(keyHash);
    if (!keyId) return undefined;
    const key = this.keys.get(keyId);
    return key ? structuredClone(key) : undefined;
  }

  async list(organizationId: string): Promise<AgentKey[]> {
    return [...this.keys.values()].filter((key) => key.organizationId === organizationId).map((key) => structuredClone(key));
  }

  async revoke(organizationId: string, keyId: string): Promise<void> {
    const key = this.keys.get(keyId);
    if (!key || key.organizationId !== organizationId) throw new Error(`agent key ${keyId} not found in organization ${organizationId}`);
    this.keys.set(keyId, { ...key, status: 'REVOKED' });
  }
}

function hashKey(rawKey: string): string {
  return createHash('sha256').update(rawKey).digest('hex');
}

export interface AgentContext {
  organizationId: string;
  key: AgentKey;
}

/** Scopes that control production but never publish. */
export const AGENT_SCOPES: readonly AgentScope[] = [
  'production:create',
  'production:read',
  'production:control',
  'artifact:read',
  'quality:read',
  'channel:read',
  'research:read',
  'studio:read',
  'studio:write',
  'generation:image',
  'generation:video',
  'generation:read',
  'generation:cancel',
];

/** Publish scopes deliberately do not exist in this milestone. */
export const NO_PUBLISH_SCOPES = true as const;

/**
 * The narrow backend the agent talks to. It is wired to the SAME store and
 * engine instances the web application uses: one production engine, one
 * control plane, two access methods.
 */
export interface AgentBackend {
  createProduction(input: { productionId: string; organizationId: string; channelId: string; projectId: string; topic: string; workflow: string }): Promise<{ productionId: string; status: string }>;
  getProduction(organizationId: string, productionId: string): Promise<unknown>;
  startProduction(organizationId: string, productionId: string): Promise<{ productionId: string; status: string }>;
  pauseProduction(organizationId: string, productionId: string): Promise<{ productionId: string; status: string }>;
  resumeProduction(organizationId: string, productionId: string): Promise<{ productionId: string; status: string }>;
  cancelProduction(organizationId: string, productionId: string): Promise<{ productionId: string; status: string }>;
  retryProduction(organizationId: string, productionId: string): Promise<{ productionId: string; status: string }>;
  requestRevision(organizationId: string, productionId: string, reason: string, sceneIds?: string[]): Promise<unknown>;
  listPendingApprovals(organizationId: string): Promise<Array<{ approvalId: string; productionId: string; action: string }>>;
  decideApproval(organizationId: string, approvalId: string, decision: 'APPROVED' | 'REJECTED' | 'REVISION_REQUESTED'): Promise<unknown>;
  usageSummary(organizationId: string): Promise<unknown>;
  getChannel(organizationId: string, channelId: string): Promise<unknown>;
}

export interface AgentApiDependencies {
  keys: AgentKeyStore;
  backend: AgentBackend;
  artifacts: ArtifactStorage;
}

export class AgentApi {
  constructor(private readonly deps: AgentApiDependencies) {}

  /** Issue a new scoped agent key; the raw key is returned exactly once. */
  async createAgentKey(organizationId: string, input: { keyId: string; label: string; scopes: AgentScope[] }): Promise<{ key: AgentKey; rawKey: string }> {
    const rawKey = `cf_agent_${randomBytes(24).toString('hex')}`;
    const key = agentKeySchema.parse({
      schemaVersion: '1.0.0',
      keyId: input.keyId,
      organizationId,
      label: input.label,
      keyHash: hashKey(rawKey),
      scopes: input.scopes,
      status: 'ACTIVE',
      createdAt: new Date().toISOString(),
    });
    await this.deps.keys.create(key);
    return { key, rawKey };
  }

  /** Authenticate an API key into an agent context. */
  async authenticate(rawKey: string): Promise<AgentContext> {
    const key = await this.deps.keys.getByHash(hashKey(rawKey));
    if (!key) throw new AgentApiError('UNAUTHENTICATED', 'invalid agent API key');
    if (key.status !== 'ACTIVE') throw new AgentApiError('FORBIDDEN', 'agent API key is revoked');
    if (key.expiresAt && new Date(key.expiresAt) < new Date()) throw new AgentApiError('FORBIDDEN', 'agent API key expired');
    return { organizationId: key.organizationId, key };
  }

  private requireScope(ctx: AgentContext, scope: AgentScope): void {
    if (!ctx.key.scopes.includes(scope)) {
      throw new AgentApiError('FORBIDDEN', `agent key lacks scope ${scope}`);
    }
  }

  private async tenantRun(ctx: AgentContext, productionId: string) {
    try {
      return await this.deps.backend.getProduction(ctx.organizationId, productionId);
    } catch {
      throw new AgentApiError('NOT_FOUND', `production ${productionId} not found in this organization`);
    }
  }

  // ------------------------------------------------------------------ tools

  /** Create a production from a validated typed request. */
  async createProduction(ctx: AgentContext, input: {
    productionId: string; channelId: string; projectId: string; topic: string; duration?: number; language?: string; style?: string; llmProvider?: 'OPENAI' | 'ANTHROPIC' | 'DEEPSEEK';
  }): Promise<{ productionId: string; status: string }> {
    this.requireScope(ctx, 'production:create');
    const created = await this.deps.backend.createProduction({
      productionId: input.productionId, organizationId: ctx.organizationId, channelId: input.channelId,
      projectId: input.projectId, topic: input.topic, workflow: input.llmProvider === 'ANTHROPIC' ? 'claude' : input.llmProvider === 'DEEPSEEK' ? 'deepseek' : input.llmProvider === 'OPENAI' ? 'openai' : 'standard',
    });
    return { productionId: created.productionId, status: created.status };
  }

  async getProduction(ctx: AgentContext, productionId: string): Promise<unknown> {
    this.requireScope(ctx, 'production:read');
    return this.tenantRun(ctx, productionId);
  }

  async startProduction(ctx: AgentContext, productionId: string): Promise<unknown> {
    this.requireScope(ctx, 'production:control');
    return this.deps.backend.startProduction(ctx.organizationId, productionId);
  }

  async pauseProduction(ctx: AgentContext, productionId: string): Promise<unknown> {
    this.requireScope(ctx, 'production:control');
    return this.deps.backend.pauseProduction(ctx.organizationId, productionId);
  }

  async resumeProduction(ctx: AgentContext, productionId: string): Promise<unknown> {
    this.requireScope(ctx, 'production:control');
    return this.deps.backend.resumeProduction(ctx.organizationId, productionId);
  }

  async cancelProduction(ctx: AgentContext, productionId: string): Promise<unknown> {
    this.requireScope(ctx, 'production:control');
    return this.deps.backend.cancelProduction(ctx.organizationId, productionId);
  }

  async retryProduction(ctx: AgentContext, productionId: string): Promise<unknown> {
    this.requireScope(ctx, 'production:control');
    return this.deps.backend.retryProduction(ctx.organizationId, productionId);
  }

  /** Human-friendly status view with per-stage progress. */
  async getProductionStatus(ctx: AgentContext, productionId: string): Promise<unknown> {
    this.requireScope(ctx, 'production:read');
    const run = (await this.tenantRun(ctx, productionId)) as { run: { status: string; currentStage: string; qualityStatus: string; revision: number; stages: Array<{ stage: string; status: string }>; error?: string } };
    const stages = run.run.stages.map((stage) => ({ stage: stage.stage, status: stage.status === 'COMPLETED' ? 'COMPLETE' : stage.status }));
    const completed = stages.filter((stage) => stage.status === 'COMPLETE').length;
    const status = agentProductionStatusSchema.parse({
      schemaVersion: '1.0.0',
      productionId,
      organizationId: ctx.organizationId,
      channelId: '',
      overallStatus: run.run.status,
      currentStage: run.run.currentStage,
      progress: stages.length > 0 ? completed / stages.length : 0,
      error: run.run.error,
      qualityStatus: run.run.qualityStatus,
      artifactStatus: run.run.status === 'PUBLISHED' || run.run.status === 'VIDEO_READY' ? 'READY' : 'PENDING',
      revisionCount: run.run.revision,
      stages,
    });
    return status;
  }

  async getProductionArtifacts(ctx: AgentContext, productionId: string): Promise<{ artifacts: ArtifactRecord[] }> {
    this.requireScope(ctx, 'artifact:read');
    await this.tenantRun(ctx, productionId);
    const artifacts = await this.deps.artifacts.listForProduction(ctx.organizationId, productionId);
    return { artifacts: artifacts.map((artifact) => ({ ...artifact })) };
  }

  async getQualityReport(ctx: AgentContext, productionId: string): Promise<{ qualityStatus: string; report?: unknown }> {
    this.requireScope(ctx, 'quality:read');
    const run = (await this.tenantRun(ctx, productionId)) as { run: { qualityStatus: string; stages: Array<{ stage: string; status: string; artifacts?: string[] }> } };
    const report = run.run.stages.find((stage) => stage.stage === 'qa');
    return { qualityStatus: run.run.qualityStatus, report: report ? { artifacts: report.artifacts } : undefined };
  }

  async getRevisionStatus(ctx: AgentContext, productionId: string): Promise<{ revisionCount: number; status: string }> {
    this.requireScope(ctx, 'production:read');
    const run = (await this.tenantRun(ctx, productionId)) as { run: { revision: number; status: string } };
    return { revisionCount: run.run.revision, status: run.run.status };
  }

  async requestRevision(ctx: AgentContext, productionId: string, reason: string, sceneIds: string[] = []): Promise<unknown> {
    this.requireScope(ctx, 'production:control');
    return this.deps.backend.requestRevision(ctx.organizationId, productionId, reason, sceneIds);
  }

  async approveProduction(ctx: AgentContext, approvalId: string, decision: 'APPROVED' | 'REJECTED'): Promise<unknown> {
    this.requireScope(ctx, 'production:control');
    const pending = await this.deps.backend.listPendingApprovals(ctx.organizationId);
    const approval = pending.find((entry) => entry.approvalId === approvalId);
    if (!approval) throw new AgentApiError('NOT_FOUND', `pending approval ${approvalId} not found`);
    return this.deps.backend.decideApproval(ctx.organizationId, approvalId, decision === 'APPROVED' ? 'APPROVED' : 'REJECTED');
  }

  /** Secure artifact URL for the requesting organization's artifact. */
  async getArtifactUrl(ctx: AgentContext, artifactId: string): Promise<{ url: string; expiresAt: string }> {
    this.requireScope(ctx, 'artifact:read');
    const artifact = await this.deps.artifacts.get(ctx.organizationId, artifactId);
    if (!artifact) throw new AgentApiError('NOT_FOUND', `artifact ${artifactId} not found in this organization`);
    return this.deps.artifacts.signDownloadUrl(ctx.organizationId, artifactId);
  }

  /** Full video result when the production finished and passed QA. */
  async getVideoResult(ctx: AgentContext, productionId: string): Promise<{ result: VideoResult }> {
    this.requireScope(ctx, 'artifact:read');
    const run = (await this.tenantRun(ctx, productionId)) as { run: { status: string } };
    const videos = (await this.deps.artifacts.listForProduction(ctx.organizationId, productionId)).filter(
      (artifact) => artifact.type === 'VIDEO' || (artifact as unknown as { artifactType?: string }).artifactType === 'video',
    );
    if ((run.run.status !== 'PUBLISHED' && run.run.status !== 'VIDEO_READY') || videos.length === 0) {
      throw new AgentApiError('NOT_READY', 'video is not ready yet', true);
    }
    const video = videos[0]!;
    const signed = await this.deps.artifacts.signDownloadUrl(ctx.organizationId, video.artifactId);
    const mimeOrFormat = video.mimeType ?? (video as unknown as { format?: string }).format ?? '';
    const result = videoResultSchema.parse({
      schemaVersion: '1.0.0',
      productionId,
      videoUrl: signed.url,
      downloadRef: `download:${video.artifactId}`,
      format: mimeOrFormat.includes('mp4') ? 'mp4' : undefined,
    });
    return { result };
  }

  async getUsage(ctx: AgentContext): Promise<unknown> {
    this.requireScope(ctx, 'production:read');
    return this.deps.backend.usageSummary(ctx.organizationId);
  }

  async getChannel(ctx: AgentContext, channelId: string): Promise<unknown> {
    this.requireScope(ctx, 'channel:read');
    return this.deps.backend.getChannel(ctx.organizationId, channelId);
  }
}
