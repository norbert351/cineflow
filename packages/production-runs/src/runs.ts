import type { ProductionRun, ProductionStatus, ProductionStage } from '@cineflow/shared';
import { PRODUCTION_TERMINAL, PRODUCTION_TRANSITIONS, productionRunSchema, productionStageSchema } from '@cineflow/shared';

/**
 * Production runs (Phase 15). A first-class, tenant-owned resource driven
 * by the production status state machine. The control plane sends COMMANDS
 * to the existing workflow engine through WorkflowCommandPort; it never
 * re-implements orchestration.
 */

export type RunCommand = 'start' | 'pause' | 'resume' | 'cancel' | 'retry' | 'requestRevision' | 'approve' | 'reject';

export interface WorkflowCommandPort {
  start(run: ProductionRun): Promise<void>;
  pause(run: ProductionRun): Promise<void>;
  resume(run: ProductionRun): Promise<void>;
  cancel(run: ProductionRun, reason?: string): Promise<void>;
  retry(run: ProductionRun): Promise<void>;
}

export interface ProductionRunStore {
  create(run: ProductionRun): Promise<ProductionRun>;
  get(organizationId: string, productionId: string): Promise<ProductionRun | undefined>;
  list(organizationId: string, channelId?: string, projectId?: string): Promise<ProductionRun[]>;
  /** Compare-and-set: only applies when the stored status still matches. */
  updateIfStatus(organizationId: string, productionId: string, expectedStatus: ProductionStatus, next: ProductionRun): Promise<ProductionRun>;
}

export class InMemoryProductionRunStore implements ProductionRunStore {
  private readonly runs = new Map<string, ProductionRun>();

  private key(organizationId: string, productionId: string): string {
    return `${organizationId}:${productionId}`;
  }

  async create(run: ProductionRun): Promise<ProductionRun> {
    const parsed = productionRunSchema.parse(run);
    this.runs.set(this.key(parsed.organizationId, parsed.productionId), structuredClone(parsed));
    return structuredClone(parsed);
  }

  async get(organizationId: string, productionId: string): Promise<ProductionRun | undefined> {
    const run = this.runs.get(this.key(organizationId, productionId));
    return run ? structuredClone(run) : undefined;
  }

  async list(organizationId: string, channelId?: string, projectId?: string): Promise<ProductionRun[]> {
    return [...this.runs.values()]
      .filter((run) => run.organizationId === organizationId)
      .filter((run) => (channelId ? run.channelId === channelId : true))
      .filter((run) => (projectId ? run.projectId === projectId : true))
      .map((run) => structuredClone(run));
  }

  async updateIfStatus(organizationId: string, productionId: string, expectedStatus: ProductionStatus, next: ProductionRun): Promise<ProductionRun> {
    const existing = this.runs.get(this.key(organizationId, productionId));
    if (!existing) throw new Error(`production ${productionId} not found in organization ${organizationId}`);
    if (existing.status !== expectedStatus) {
      throw new ConcurrentTransitionError(productionId, expectedStatus, existing.status);
    }
    const parsed = productionRunSchema.parse(next);
    this.runs.set(this.key(organizationId, productionId), parsed);
    return structuredClone(parsed);
  }
}

export class ConcurrentTransitionError extends Error {
  readonly code = 'CONCURRENT_TRANSITION';
  constructor(readonly productionId: string, readonly expected: ProductionStatus, readonly actual: ProductionStatus) {
    super(`production ${productionId} is ${actual}, not ${expected}; concurrent command lost the race`);
  }
}

export class IllegalTransitionError extends Error {
  readonly code = 'ILLEGAL_TRANSITION';
  constructor(readonly from: ProductionStatus, readonly to: ProductionStatus) {
    super(`illegal production transition ${from} -> ${to}`);
  }
}

export interface ProductionRunOptions {
  stages?: string[];
}

const DEFAULT_STAGES = [
  'research', 'script', 'creative', 'scenes', 'assets', 'timeline', 'editing',
  'render', 'qa', 'approval', 'publishing', 'analytics', 'learning',
];

export class ProductionRunService {
  constructor(
    private readonly store: ProductionRunStore,
    private readonly workflow: WorkflowCommandPort,
    private readonly options: ProductionRunOptions = {},
  ) {}

  private newStage(stage: string): ProductionStage {
    return productionStageSchema.parse({ stage, status: 'PENDING', attempts: 0 });
  }

  private touch(run: ProductionRun, patch: Partial<ProductionRun>): ProductionRun {
    return productionRunSchema.parse({ ...run, ...patch, updatedAt: new Date().toISOString() });
  }

  async create(input: {
    productionId: string; organizationId: string; channelId: string; projectId: string;
    topic: string; workflow: string; revision?: number; tenantOwner: string;
  }): Promise<ProductionRun> {
    const now = new Date().toISOString();
    const run = productionRunSchema.parse({
      schemaVersion: '1.0.0',
      productionId: input.productionId,
      organizationId: input.organizationId,
      channelId: input.channelId,
      projectId: input.projectId,
      topic: input.topic,
      workflow: input.workflow,
      status: 'DRAFT',
      currentStage: (this.options.stages ?? DEFAULT_STAGES)[0]!,
      createdAt: now,
      updatedAt: now,
      revision: input.revision ?? 0,
      qualityStatus: 'UNKNOWN',
      publicationStatus: 'UNPUBLISHED',
      stages: (this.options.stages ?? DEFAULT_STAGES).map((stage) => this.newStage(stage)),
      tenantOwner: input.tenantOwner,
    });
    return this.store.create(run);
  }

  async get(organizationId: string, productionId: string): Promise<ProductionRun> {
    const run = await this.store.get(organizationId, productionId);
    if (!run) throw new Error(`production ${productionId} not found in organization ${organizationId}`);
    return run;
  }

  /** Start a DRAFT run: DRAFT -> QUEUED (command) -> RUNNING. */
  async start(organizationId: string, productionId: string): Promise<ProductionRun> {
    const run = await this.get(organizationId, productionId);
    const next = this.transition(run, 'QUEUED');
    const queued = await this.store.updateIfStatus(organizationId, productionId, run.status, next);
    await this.workflow.start(queued);
    const running = this.transition(queued, 'RUNNING');
    return this.store.updateIfStatus(organizationId, productionId, 'QUEUED', running);
  }

  async pause(organizationId: string, productionId: string): Promise<ProductionRun> {
    const run = await this.get(organizationId, productionId);
    const next = this.transition(run, 'PAUSED');
    const paused = await this.store.updateIfStatus(organizationId, productionId, run.status, next);
    await this.workflow.pause(paused);
    return paused;
  }

  async resume(organizationId: string, productionId: string): Promise<ProductionRun> {
    const run = await this.get(organizationId, productionId);
    const next = this.transition(run, 'RUNNING');
    const resumed = await this.store.updateIfStatus(organizationId, productionId, run.status, next);
    await this.workflow.resume(resumed);
    return resumed;
  }

  async cancel(organizationId: string, productionId: string, reason?: string): Promise<ProductionRun> {
    const run = await this.get(organizationId, productionId);
    const next = this.transition(run, 'CANCELLED', { error: reason });
    const cancelled = await this.store.updateIfStatus(organizationId, productionId, run.status, next);
    await this.workflow.cancel(cancelled, reason);
    return cancelled;
  }

  /** Retry a FAILED run: FAILED -> QUEUED -> RUNNING. */
  async retry(organizationId: string, productionId: string): Promise<ProductionRun> {
    const run = await this.get(organizationId, productionId);
    const next = this.transition(run, 'QUEUED', { error: undefined });
    const queued = await this.store.updateIfStatus(organizationId, productionId, run.status, next);
    await this.workflow.retry(queued);
    const running = this.transition(queued, 'RUNNING');
    return this.store.updateIfStatus(organizationId, productionId, 'QUEUED', running);
  }

  /** Move a run to AWAITING_APPROVAL when a gate requires it. */
  async awaitApproval(organizationId: string, productionId: string, stage: string): Promise<ProductionRun> {
    const run = await this.get(organizationId, productionId);
    const next = this.transition(run, 'AWAITING_APPROVAL');
    return this.store.updateIfStatus(organizationId, productionId, run.status, this.touch(next, { currentStage: stage }));
  }

  /** Approve from AWAITING_APPROVAL: the approval center decides the next status. */
  async decideApproval(organizationId: string, productionId: string, decision: 'APPROVED' | 'REJECTED' | 'REVISION_REQUESTED', nextStatus: ProductionStatus): Promise<ProductionRun> {
    const run = await this.get(organizationId, productionId);
    const next = this.transition(run, nextStatus);
    return this.store.updateIfStatus(organizationId, productionId, run.status, next);
  }

  /** Advance within an already-approved flow (e.g. RENDERING -> QUALITY_CHECK). */
  async advance(organizationId: string, productionId: string, to: ProductionStatus, stage?: string): Promise<ProductionRun> {
    const run = await this.get(organizationId, productionId);
    const next = this.transition(run, to);
    return this.store.updateIfStatus(organizationId, productionId, run.status, this.touch(next, stage ? { currentStage: stage } : {}));
  }

  /** Mark a run failed with an error, preserving the error message. */
  async fail(organizationId: string, productionId: string, error: string): Promise<ProductionRun> {
    const run = await this.get(organizationId, productionId);
    const next = this.transition(run, 'FAILED', { error });
    return this.store.updateIfStatus(organizationId, productionId, run.status, next);
  }

  /** Update stage bookkeeping within a run. */
  async updateStage(organizationId: string, productionId: string, stage: string, patch: Partial<ProductionStage>): Promise<ProductionRun> {
    const run = await this.get(organizationId, productionId);
    const stages = run.stages.map((s) => (s.stage === stage ? productionStageSchema.parse({ ...s, ...patch }) : s));
    return this.store.updateIfStatus(organizationId, productionId, run.status, this.touch(run, { stages }));
  }

  private transition(run: ProductionRun, to: ProductionStatus, patch: Partial<ProductionRun> = {}): ProductionRun {
    if (PRODUCTION_TERMINAL.includes(run.status) && to !== run.status) {
      throw new IllegalTransitionError(run.status, to);
    }
    const legal = PRODUCTION_TRANSITIONS[run.status];
    if (!legal.includes(to)) {
      throw new IllegalTransitionError(run.status, to);
    }
    const now = new Date().toISOString();
    const completedAt = PRODUCTION_TERMINAL.includes(to) ? now : run.completedAt;
    return productionRunSchema.parse({
      ...run,
      ...patch,
      status: to,
      updatedAt: now,
      completedAt,
      startedAt: run.startedAt ?? (to === 'QUEUED' || to === 'RUNNING' ? now : undefined),
    });
  }
}
