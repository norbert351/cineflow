/**
 * ProductionService — the ONE production entry point shared by the Web API
 * and the Agent API. No web-specific or agent-specific production logic
 * lives anywhere else. It orchestrates through the existing ControlPlane
 * (typed commands) with the Postgres repositories as the persistence layer,
 * enforces quotas before expensive work, records usage/audit, and delivers
 * artifacts via the signed-URL store.
 */
import type { ProductionRun } from '@cineflow/shared';
import type { ControlPlane } from '@cineflow/control-plane';
import type { PostgresRepositories } from './repositories.js';
import type { ArtifactStore, ArtifactRecord } from './artifacts.js';

export class ProductionServiceError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

/** External production request (validated before touching the engine). */
export interface ProductionRequest {
  organizationId: string;
  userId: string;
  channelId: string;
  projectId?: string;
  topic: string;
  workflow?: string;
  duration?: string;
  audience?: string;
  instructions?: string;
  visualPreferences?: string[];
  voicePreferences?: Record<string, unknown>;
  referenceFiles?: string[];
  idempotencyKey?: string;
}

export interface ProductionServiceDeps {
  controlPlane: ControlPlane;
  repositories: PostgresRepositories;
  artifacts: ArtifactStore;
  /** Engine runner: executes the CineFlow pipeline for a production id. */
  engine: {
    run(organizationId: string, productionId: string, options?: { revisionRequest?: { reason: string; sceneIds?: string[] } }): Promise<void>;
  };
}

export class ProductionService {
  constructor(private readonly deps: ProductionServiceDeps) {}

  /** Create a production from an external request. Idempotency-safe. */
  async create(input: ProductionRequest): Promise<{ productionId: string; status: string }> {
    const { organizationId, userId, channelId, projectId, topic, idempotencyKey, workflow } = input;

    // Idempotency: a retried create must return the SAME production.
    if (idempotencyKey) {
      const existing = await this.deps.repositories.idempotency.get(organizationId, idempotencyKey);
      if (existing) {
        return { productionId: existing.resourceId, status: 'EXISTING' };
      }
    }

    // Channel must exist and belong to the tenant (RLS-backed).
    const channel = await this.deps.repositories.channels.get(organizationId, channelId);
    if (!channel) throw new ProductionServiceError('CHANNEL_NOT_FOUND', `channel ${channelId} not found`);

    // Quota check BEFORE expensive work.
    await this.deps.repositories.usage.enforce(organizationId, 'PRODUCTIONS', 1);

    const productionId = `prod-${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;
    const run = await this.deps.repositories.runs.create({
      productionId,
      organizationId,
      channelId,
      projectId: projectId ?? '',
      topic,
      workflow: workflow ?? 'standard',
      tenantOwner: organizationId,
    });

    await this.deps.repositories.usage.record({
      schemaVersion: '1.0.0',
      eventId: `use-${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`,
      organizationId,
      channelId,
      productionId,
      provider: 'platform',
      operation: 'PRODUCTIONS',
      units: 1,
      costKind: 'UNKNOWN',
      timestamp: new Date().toISOString(),
      metadata: { topic, workflow: run.workflow },
    });

    await this.deps.repositories.audit.record({
      organizationId,
      userId,
      action: 'production.created',
      resource: 'production',
      resourceId: productionId,
      newState: { status: run.status, channelId, topic },
    });

    if (idempotencyKey) {
      await this.deps.repositories.idempotency.set(organizationId, idempotencyKey, productionId);
    }
    return { productionId, status: run.status };
  }

  /** Start the production engine (async; the HTTP request returns immediately). */
  async start(organizationId: string, productionId: string, userId: string): Promise<ProductionRun> {
    const run = await this.deps.repositories.runs.start(organizationId, productionId);
    await this.deps.repositories.audit.record({
      organizationId,
      userId,
      action: 'production.started',
      resource: 'production',
      resourceId: productionId,
      newState: { status: run.status },
    });
    // Fire the engine without blocking the caller.
    void this.deps.engine.run(organizationId, productionId).catch(async (error: unknown) => {
      await this.deps.repositories.runs.markFailed(organizationId, productionId, error instanceof Error ? error.message : 'engine failure');
      await this.deps.repositories.audit.record({
        organizationId,
        userId,
        action: 'production.failed',
        resource: 'production',
        resourceId: productionId,
        newState: { error: error instanceof Error ? error.message : 'engine failure' },
      });
    });
    return run;
  }

  async pause(organizationId: string, productionId: string, userId: string): Promise<ProductionRun> {
    const run = await this.deps.repositories.runs.pause(organizationId, productionId);
    await this.deps.repositories.audit.record({ organizationId, userId, action: 'production.paused', resource: 'production', resourceId: productionId });
    return run;
  }

  async resume(organizationId: string, productionId: string, userId: string): Promise<ProductionRun> {
    const run = await this.deps.repositories.runs.resume(organizationId, productionId);
    await this.deps.repositories.audit.record({ organizationId, userId, action: 'production.resumed', resource: 'production', resourceId: productionId });
    return run;
  }

  async cancel(organizationId: string, productionId: string, userId: string, reason?: string): Promise<ProductionRun> {
    const run = await this.deps.repositories.runs.cancel(organizationId, productionId, reason);
    await this.deps.repositories.audit.record({ organizationId, userId, action: 'production.cancelled', resource: 'production', resourceId: productionId, newState: { reason: reason ?? null } });
    return run;
  }

  async retry(organizationId: string, productionId: string, userId: string): Promise<ProductionRun> {
    const run = await this.deps.repositories.runs.retry(organizationId, productionId);
    await this.deps.repositories.audit.record({ organizationId, userId, action: 'production.retried', resource: 'production', resourceId: productionId });
    return run;
  }

  async revise(organizationId: string, productionId: string, userId: string, reason: string, sceneIds: string[] = []): Promise<{ productionId: string; status: string; revisionQueued: true }> {
    const current = await this.deps.repositories.runs.get(organizationId, productionId);
    if (!['REVISION_REQUIRED', 'AWAITING_APPROVAL'].includes(current.status)) {
      throw new ProductionServiceError('REVISION_NOT_ALLOWED', `production must be awaiting review or revision, current status is ${current.status}`);
    }
    const pendingApprovals = await this.deps.repositories.approvals.listPending(organizationId);
    const pending = pendingApprovals.find((approval) => approval.productionId === productionId);
    if (pending) {
      await this.deps.repositories.approvals.decide(organizationId, pending.approvalId, 'REVISION_REQUESTED', userId, reason, current.status, 'REVISION_REQUIRED');
    }
    const run = await this.deps.repositories.runs.startRevision(organizationId, productionId, sceneIds.length > 0 ? 'asset_selection' : 'timeline_planning');
    await this.deps.repositories.events.record({ organizationId, productionId, event: 'quality.human_revision_requested', stage: 'quality_review', payload: { reason, sceneIds } });
    await this.deps.repositories.audit.record({
      organizationId, userId, action: 'production.human_revision_requested',
      resource: 'production', resourceId: productionId,
      previousState: { status: current.status },
      newState: { status: run.status, reason, sceneIds },
    });
    void this.deps.engine.run(organizationId, productionId, { revisionRequest: { reason, sceneIds } }).catch(async (error: unknown) => {
      await this.deps.repositories.runs.markFailed(organizationId, productionId, error instanceof Error ? error.message : 'targeted revision failed');
    });
    return { productionId, status: run.status, revisionQueued: true };
  }

  async get(organizationId: string, productionId: string): Promise<ProductionRun> {
    return await this.deps.repositories.runs.get(organizationId, productionId);
  }

  async list(organizationId: string, channelId?: string, projectId?: string): Promise<ProductionRun[]> {
    return await this.deps.repositories.runs.list(organizationId, channelId, projectId);
  }

  /** Artifact delivery: metadata + signed URL (never filesystem paths). */
  async artifact(organizationId: string, artifactId: string): Promise<{ record: ArtifactRecord; signedUrl: string; expiresAt: string }> {
    const record = await this.deps.artifacts.get(organizationId, artifactId);
    if (!record) throw new ProductionServiceError('ARTIFACT_NOT_FOUND', `artifact ${artifactId} not found`);
    const signed = await this.deps.artifacts.signedUrl(organizationId, artifactId);
    if (!signed) throw new ProductionServiceError('ARTIFACT_NOT_READY', `artifact ${artifactId} is not ready`);
    return { record, signedUrl: signed.url, expiresAt: signed.expiresAt };
  }

  async artifactsFor(organizationId: string, productionId: string): Promise<ArtifactRecord[]> {
    return await this.deps.artifacts.listForProduction(organizationId, productionId);
  }

  /** Resolve a signed token to bytes (web download + agent share the same path). */
  async resolveSigned(token: string): Promise<{ record: ArtifactRecord; bytes: Uint8Array } | undefined> {
    return await this.deps.artifacts.resolveSignedToken(token);
  }
}
