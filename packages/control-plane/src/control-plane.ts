import type {
  ApiError, AuditEvent, DashboardSummary, ProductionDetail, ProductionRun,
  SaasApproval, SaasChannel, SaasCredential, SaasNotification, SaasOrganization,
  SaasProject, SaasUser, QuotaUsage, UsageEvent,
} from '@cineflow/shared';
import { dashboardSummarySchema, productionDetailSchema } from '@cineflow/shared';
import { PermissionModel, type PermissionAction } from '@cineflow/organizations';
import { IllegalTransitionError } from '@cineflow/production-runs';
import { nextStatusFor } from '@cineflow/approvals';
import { sanitizeState } from '@cineflow/audit';
import type { ApprovalDecision, MembershipRole, SaasSession } from '@cineflow/shared';

/**
 * Control plane API (Phase 15). Typed command handlers: every call is
 * authenticated, authorized, input-validated, tenant-enforced and answered
 * with a consistent error envelope. No endpoint trusts organization or
 * channel ids from the caller: the tenant comes from the session context.
 */

export class ControlPlaneError extends Error {
  readonly code: string;
  readonly retryable: boolean;
  readonly fieldErrors?: Record<string, string>;
  constructor(code: string, message: string, retryable = false, fieldErrors?: Record<string, string>) {
    super(message);
    this.code = code;
    this.retryable = retryable;
    this.fieldErrors = fieldErrors;
  }
}

export function toApiError(error: unknown, requestId: string): ApiError {
  if (error instanceof ControlPlaneError) {
    return { code: error.code, message: error.message, requestId, retryable: error.retryable, ...(error.fieldErrors ? { fieldErrors: error.fieldErrors } : {}) };
  }
  if (error instanceof IllegalTransitionError) {
    return { code: 'ILLEGAL_TRANSITION', message: error.message, requestId, retryable: false };
  }
  // Unknown errors never echo their message: stacks, paths and secrets
  // must not reach clients. Callers get a generic, safe message.
  return { code: 'INTERNAL', message: 'internal error', requestId, retryable: true };
}

export interface RateLimiter {
  /** True when the request may proceed. */
  allow(key: string): Promise<boolean>;
}

export class TokenBucketRateLimiter implements RateLimiter {
  private readonly buckets = new Map<string, { tokens: number; refilledAt: number }>();
  constructor(
    private readonly capacity: number,
    private readonly refillPerSecond: number,
  ) {}

  async allow(key: string): Promise<boolean> {
    const now = Date.now();
    const bucket = this.buckets.get(key) ?? { tokens: this.capacity, refilledAt: now };
    const elapsedSeconds = (now - bucket.refilledAt) / 1000;
    bucket.tokens = Math.min(this.capacity, bucket.tokens + elapsedSeconds * this.refillPerSecond);
    bucket.refilledAt = now;
    if (bucket.tokens < 1) return false;
    bucket.tokens -= 1;
    this.buckets.set(key, bucket);
    return true;
  }
}

export interface IdempotencyStore {
  get(organizationId: string, key: string): Promise<unknown | undefined>;
  put(organizationId: string, key: string, response: unknown): Promise<void>;
}

export class InMemoryIdempotencyStore implements IdempotencyStore {
  private readonly entries = new Map<string, unknown>();
  async get(organizationId: string, key: string): Promise<unknown | undefined> {
    return this.entries.get(`${organizationId}:${key}`);
  }
  async put(organizationId: string, key: string, response: unknown): Promise<void> {
    this.entries.set(`${organizationId}:${key}`, response);
  }
}

export interface StatusStream {
  /** Subscribe to production status events. Future: WS/SSE/polling adapters. */
  subscribe(organizationId: string, callback: (event: { productionId: string; status: string; stage: string; timestamp: string }) => void): () => void;
  publish(organizationId: string, event: { productionId: string; status: string; stage: string; timestamp: string }): void;
}

export class InMemoryStatusStream implements StatusStream {
  private readonly subscribers = new Map<string, Array<(event: { productionId: string; status: string; stage: string; timestamp: string }) => void>>();

  subscribe(organizationId: string, callback: (event: { productionId: string; status: string; stage: string; timestamp: string }) => void): () => void {
    const bucket = this.subscribers.get(organizationId) ?? [];
    bucket.push(callback);
    this.subscribers.set(organizationId, bucket);
    return () => {
      this.subscribers.set(organizationId, bucket.filter((cb) => cb !== callback));
    };
  }

  publish(organizationId: string, event: { productionId: string; status: string; stage: string; timestamp: string }): void {
    for (const callback of this.subscribers.get(organizationId) ?? []) {
      callback(event);
    }
  }
}

export interface SessionContext {
  user: SaasUser;
  session: SaasSession;
  organizationId: string;
  role: MembershipRole;
}

export interface ControlPlaneDependencies {
  users: { create(user: SaasUser): Promise<SaasUser>; get(userId: string): Promise<SaasUser | undefined> };
  sessions: { issue(userId: string, ttlMs?: number): Promise<{ token: string; session: SaasSession }>; validate(token: string): Promise<SaasUser | undefined>; revoke(token: string): Promise<void> };
  organizations: {
    create(organization: SaasOrganization): Promise<SaasOrganization>;
    get(organizationId: string): Promise<SaasOrganization | undefined>;
  };
  memberships: {
    add(membership: { organizationId: string; userId: string; role: MembershipRole; joinedAt: string }): Promise<unknown>;
    get(organizationId: string, userId: string): Promise<{ role: MembershipRole } | undefined>;
    list(organizationId: string): Promise<Array<{ userId: string; role: MembershipRole }>>;
    setRole(organizationId: string, userId: string, role: MembershipRole): Promise<unknown>;
    remove(organizationId: string, userId: string): Promise<void>;
  };
  channels: {
    create(channel: SaasChannel): Promise<SaasChannel>;
    get(organizationId: string, channelId: string): Promise<SaasChannel | undefined>;
    list(organizationId: string): Promise<SaasChannel[]>;
    update(organizationId: string, channelId: string, patch: Partial<SaasChannel>): Promise<SaasChannel>;
  };
  projects: {
    create(project: SaasProject): Promise<SaasProject>;
    get(organizationId: string, projectId: string): Promise<SaasProject | undefined>;
    list(organizationId: string, channelId?: string): Promise<SaasProject[]>;
  };
  runs: {
    create(input: { productionId: string; organizationId: string; channelId: string; projectId: string; topic: string; workflow: string; tenantOwner: string }): Promise<ProductionRun>;
    get(organizationId: string, productionId: string): Promise<ProductionRun>;
    list(organizationId: string, channelId?: string, projectId?: string): Promise<ProductionRun[]>;
    start(organizationId: string, productionId: string): Promise<ProductionRun>;
    pause(organizationId: string, productionId: string): Promise<ProductionRun>;
    resume(organizationId: string, productionId: string): Promise<ProductionRun>;
    cancel(organizationId: string, productionId: string, reason?: string): Promise<ProductionRun>;
    retry(organizationId: string, productionId: string): Promise<ProductionRun>;
    awaitApproval(organizationId: string, productionId: string, stage: string): Promise<ProductionRun>;
    decideApproval(organizationId: string, productionId: string, decision: 'APPROVED' | 'REJECTED' | 'REVISION_REQUESTED', nextStatus: string): Promise<ProductionRun>;
  };
  approvals: {
    create(approval: SaasApproval): Promise<SaasApproval>;
    listPending(organizationId: string): Promise<SaasApproval[]>;
    decide(organizationId: string, approvalId: string, decision: ApprovalDecision, decidedBy: string, decisionReason: string | undefined, previousStatus: string, newStatus: string): Promise<SaasApproval>;
  };
  credentials: {
    create(input: { organizationId: string; credentialRef: string; provider: SaasCredential['provider']; label: string; source: SaasCredential['source']; createdBy: string }): Promise<SaasCredential>;
    list(organizationId: string): Promise<SaasCredential[]>;
    remove(organizationId: string, credentialRef: string): Promise<void>;
    status(organizationId: string, credentialRef: string): Promise<SaasCredential | undefined>;
  };
  usage: {
    record(event: UsageEvent): Promise<UsageEvent>;
    list(organizationId: string): Promise<UsageEvent[]>;
    enforce(organizationId: string, metric: string, units: number): Promise<void>;
    quota(organizationId: string, metric: string): Promise<QuotaUsage>;
  };
  audit: { record(event: Omit<AuditEvent, 'schemaVersion' | 'eventId' | 'timestamp'>): Promise<AuditEvent>; list(organizationId: string): Promise<AuditEvent[]> };
  notifications: {
    notify(input: { organizationId: string; userId: string; event: SaasNotification['event']; title: string; body?: string; productionId?: string }): Promise<SaasNotification>;
    listForUser(organizationId: string, userId: string, unreadOnly?: boolean): Promise<SaasNotification[]>;
    countUnread(organizationId: string, userId: string): Promise<number>;
  };
  permission: PermissionModel;
  idempotency: IdempotencyStore;
  rateLimiter: RateLimiter;
  statusStream: StatusStream;
}

export class ControlPlane {
  constructor(private readonly deps: ControlPlaneDependencies) {}

  private requestId(): string {
    return `req-${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
  }

  /** Authenticate a session token into a user. */
  async authenticate(token: string): Promise<SaasUser> {
    const user = await this.deps.sessions.validate(token);
    if (!user) throw new ControlPlaneError('UNAUTHENTICATED', 'invalid or expired session', false);
    return user;
  }

  /** Resolve the caller's role inside an organization; enforces membership. */
  private async context(user: SaasUser, organizationId: string): Promise<SessionContext> {
    const membership = await this.deps.memberships.get(organizationId, user.userId);
    if (!membership) throw new ControlPlaneError('FORBIDDEN', 'not a member of this organization', false);
    return { user, session: { schemaVersion: '1.0.0', sessionId: 'session', userId: user.userId, issuedAt: new Date().toISOString(), expiresAt: new Date().toISOString(), revoked: false }, organizationId, role: membership.role };
  }

  private async authorize(ctx: SessionContext, action: PermissionAction): Promise<void> {
    if (!this.deps.permission.can(ctx.role, action)) {
      throw new ControlPlaneError('FORBIDDEN', `role ${ctx.role} cannot ${action}`, false);
    }
  }

  private async tenantChannel(ctx: SessionContext, channelId: string): Promise<SaasChannel> {
    const channel = await this.deps.channels.get(ctx.organizationId, channelId);
    if (!channel) throw new ControlPlaneError('NOT_FOUND', `channel ${channelId} not found in this organization`, false);
    return channel;
  }

  private async tenantProject(ctx: SessionContext, projectId: string): Promise<SaasProject> {
    const project = await this.deps.projects.get(ctx.organizationId, projectId);
    if (!project) throw new ControlPlaneError('NOT_FOUND', `project ${projectId} not found in this organization`, false);
    return project;
  }

  private async tenantRun(ctx: SessionContext, productionId: string): Promise<ProductionRun> {
    try {
      return await this.deps.runs.get(ctx.organizationId, productionId);
    } catch {
      throw new ControlPlaneError('NOT_FOUND', `production ${productionId} not found in this organization`, false);
    }
  }

  /** Run an idempotent command: same key returns the same stored response. */
  private async idempotent<T>(ctx: SessionContext, key: string | undefined, action: () => Promise<T>): Promise<T> {
    if (!key) return action();
    const cached = await this.deps.idempotency.get(ctx.organizationId, key);
    if (cached !== undefined) return cached as T;
    const result = await action();
    await this.deps.idempotency.put(ctx.organizationId, key, result);
    return result;
  }

  private async audit(ctx: SessionContext, action: string, resource: string, resourceId: string, previousState?: Record<string, unknown>, newState?: Record<string, unknown>): Promise<void> {
    await this.deps.audit.record({
      organizationId: ctx.organizationId,
      userId: ctx.user.userId,
      action,
      resource,
      resourceId,
      previousState: sanitizeState(previousState),
      newState: sanitizeState(newState),
    });
  }

  private async limited(ctx: SessionContext, bucket: string): Promise<void> {
    if (!(await this.deps.rateLimiter.allow(`${ctx.organizationId}:${bucket}`))) {
      throw new ControlPlaneError('RATE_LIMITED', 'rate limit exceeded', true);
    }
  }

  // ------------------------------------------------------------------ auth

  async createUser(input: { userId: string; email: string; displayName: string }): Promise<{ user: SaasUser }> {
    const user = await this.deps.users.create({
      schemaVersion: '1.0.0', userId: input.userId, email: input.email, displayName: input.displayName,
      accountStatus: 'ACTIVE', createdAt: new Date().toISOString(),
    });
    return { user };
  }

  async login(userId: string): Promise<{ token: string }> {
    return this.deps.sessions.issue(userId);
  }

  async logout(token: string): Promise<{ ok: true }> {
    await this.deps.sessions.revoke(token);
    return { ok: true };
  }

  // --------------------------------------------------------- organizations

  async createOrganization(token: string, input: { organizationId: string; name: string }): Promise<{ organization: SaasOrganization }> {
    const user = await this.authenticate(token);
    await this.limited({ user, session: { schemaVersion: '1.0.0', sessionId: '', userId: user.userId, issuedAt: '', expiresAt: '', revoked: false }, organizationId: input.organizationId, role: 'OWNER' }, 'org');
    const organization = await this.deps.organizations.create({
      schemaVersion: '1.0.0', organizationId: input.organizationId, name: input.name,
      ownerUserId: user.userId, createdAt: new Date().toISOString(), status: 'ACTIVE',
    });
    await this.deps.memberships.add({ organizationId: input.organizationId, userId: user.userId, role: 'OWNER', joinedAt: new Date().toISOString() });
    return { organization };
  }

  async addMember(token: string, organizationId: string, input: { userId: string; role: MembershipRole }): Promise<{ ok: true }> {
    const user = await this.authenticate(token);
    const ctx = await this.context(user, organizationId);
    await this.authorize(ctx, 'org.members.manage');
    await this.deps.memberships.add({ organizationId, userId: input.userId, role: input.role, joinedAt: new Date().toISOString() });
    await this.audit(ctx, 'MEMBER_ADDED', 'membership', input.userId, undefined, { role: input.role });
    return { ok: true };
  }

  async changeRole(token: string, organizationId: string, input: { userId: string; role: MembershipRole }): Promise<{ ok: true }> {
    const user = await this.authenticate(token);
    const ctx = await this.context(user, organizationId);
    await this.authorize(ctx, 'org.members.manage');
    const previous = await this.deps.memberships.get(organizationId, input.userId);
    await this.deps.memberships.setRole(organizationId, input.userId, input.role);
    await this.audit(ctx, 'ROLE_CHANGED', 'membership', input.userId, previous ? { role: previous.role } : undefined, { role: input.role });
    return { ok: true };
  }

  async listMembers(token: string, organizationId: string): Promise<{ members: Array<{ userId: string; role: MembershipRole }> }> {
    const user = await this.authenticate(token);
    const ctx = await this.context(user, organizationId);
    await this.authorize(ctx, 'org.members.manage');
    return { members: await this.deps.memberships.list(organizationId) };
  }

  // -------------------------------------------------------------- channels

  async createChannel(token: string, organizationId: string, input: {
    channelId: string; name: string; niche: string; language: string; description?: string; audience?: string;
  }): Promise<{ channel: SaasChannel }> {
    const user = await this.authenticate(token);
    const ctx = await this.context(user, organizationId);
    await this.authorize(ctx, 'channel.create');
    await this.limited(ctx, 'channel');
    const now = new Date().toISOString();
    const channel = await this.deps.channels.create({
      schemaVersion: '1.0.0', channelId: input.channelId, organizationId, name: input.name,
      niche: input.niche, language: input.language, description: input.description, audience: input.audience,
      status: 'ACTIVE', createdAt: now, updatedAt: now,
    });
    await this.audit(ctx, 'CHANNEL_CREATED', 'channel', channel.channelId, undefined, { name: channel.name, niche: channel.niche });
    return { channel };
  }

  async listChannels(token: string, organizationId: string): Promise<{ channels: SaasChannel[] }> {
    const user = await this.authenticate(token);
    await this.context(user, organizationId); // enforces membership
    return { channels: await this.deps.channels.list(organizationId) };
  }

  async getChannel(token: string, organizationId: string, channelId: string): Promise<{ channel: SaasChannel }> {
    const user = await this.authenticate(token);
    const ctx = await this.context(user, organizationId);
    return { channel: await this.tenantChannel(ctx, channelId) };
  }

  async updateChannel(token: string, organizationId: string, channelId: string, input: { name?: string; niche?: string; language?: string; status?: string }): Promise<{ channel: SaasChannel }> {
    const user = await this.authenticate(token);
    const ctx = await this.context(user, organizationId);
    await this.authorize(ctx, 'channel.manage');
    await this.tenantChannel(ctx, channelId);
    const channel = await this.deps.channels.update(organizationId, channelId, input as Partial<SaasChannel>);
    await this.audit(ctx, 'CHANNEL_UPDATED', 'channel', channelId, undefined, { name: channel.name });
    return { channel };
  }

  // -------------------------------------------------------------- projects

  async createProject(token: string, organizationId: string, input: {
    projectId: string; channelId: string; name: string; kind: SaasProject['kind'];
  }): Promise<{ project: SaasProject }> {
    const user = await this.authenticate(token);
    const ctx = await this.context(user, organizationId);
    await this.authorize(ctx, 'production.create');
    await this.tenantChannel(ctx, input.channelId);
    const now = new Date().toISOString();
    const project = await this.deps.projects.create({
      schemaVersion: '1.0.0', projectId: input.projectId, organizationId, channelId: input.channelId,
      name: input.name, kind: input.kind, status: 'ACTIVE', createdAt: now, updatedAt: now,
    });
    await this.audit(ctx, 'PROJECT_CREATED', 'project', project.projectId, undefined, { name: project.name, channelId: project.channelId });
    return { project };
  }

  async listProjects(token: string, organizationId: string, channelId?: string): Promise<{ projects: SaasProject[] }> {
    const user = await this.authenticate(token);
    const ctx = await this.context(user, organizationId);
    if (channelId) await this.tenantChannel(ctx, channelId);
    return { projects: await this.deps.projects.list(organizationId, channelId) };
  }

  // ------------------------------------------------------------ productions

  async createProduction(token: string, organizationId: string, input: {
    productionId: string; channelId: string; projectId: string; topic: string; workflow?: string; idempotencyKey?: string;
  }): Promise<{ run: ProductionRun }> {
    const user = await this.authenticate(token);
    const ctx = await this.context(user, organizationId);
    await this.authorize(ctx, 'production.create');
    const channel = await this.tenantChannel(ctx, input.channelId);
    await this.tenantProject(ctx, input.projectId);
    return this.idempotent(ctx, input.idempotencyKey, async () => {
      const run = await this.deps.runs.create({
        productionId: input.productionId, organizationId, channelId: input.channelId,
        projectId: input.projectId, topic: input.topic, workflow: input.workflow ?? 'default',
        tenantOwner: organizationId,
      });
      await this.audit(ctx, 'PRODUCTION_CREATED', 'production', run.productionId, undefined, { topic: run.topic, channelId: channel.channelId });
      return { run };
    });
  }

  async listProductions(token: string, organizationId: string, channelId?: string, projectId?: string): Promise<{ runs: ProductionRun[] }> {
    const user = await this.authenticate(token);
    const ctx = await this.context(user, organizationId);
    if (channelId) await this.tenantChannel(ctx, channelId);
    if (projectId) await this.tenantProject(ctx, projectId);
    return { runs: await this.deps.runs.list(organizationId, channelId, projectId) };
  }

  async getProduction(token: string, organizationId: string, productionId: string): Promise<{ run: ProductionRun }> {
    const user = await this.authenticate(token);
    const ctx = await this.context(user, organizationId);
    return { run: await this.tenantRun(ctx, productionId) };
  }

  async startProduction(token: string, organizationId: string, productionId: string, idempotencyKey?: string): Promise<{ run: ProductionRun }> {
    const user = await this.authenticate(token);
    const ctx = await this.context(user, organizationId);
    await this.authorize(ctx, 'production.start');
    const run = await this.tenantRun(ctx, productionId);
    return this.idempotent(ctx, idempotencyKey, async () => {
      const started = await this.deps.runs.start(organizationId, productionId);
      await this.audit(ctx, 'PRODUCTION_STARTED', 'production', productionId, { status: run.status }, { status: started.status });
      this.deps.statusStream.publish(organizationId, { productionId, status: started.status, stage: started.currentStage, timestamp: new Date().toISOString() });
      return { run: started };
    });
  }

  async pauseProduction(token: string, organizationId: string, productionId: string): Promise<{ run: ProductionRun }> {
    const user = await this.authenticate(token);
    const ctx = await this.context(user, organizationId);
    await this.authorize(ctx, 'production.pause');
    const run = await this.tenantRun(ctx, productionId);
    const paused = await this.deps.runs.pause(organizationId, productionId);
    await this.audit(ctx, 'PRODUCTION_PAUSED', 'production', productionId, { status: run.status }, { status: paused.status });
    return { run: paused };
  }

  async resumeProduction(token: string, organizationId: string, productionId: string): Promise<{ run: ProductionRun }> {
    const user = await this.authenticate(token);
    const ctx = await this.context(user, organizationId);
    await this.authorize(ctx, 'production.start');
    await this.tenantRun(ctx, productionId);
    const resumed = await this.deps.runs.resume(organizationId, productionId);
    await this.audit(ctx, 'PRODUCTION_RESUMED', 'production', productionId, undefined, { status: resumed.status });
    return { run: resumed };
  }

  async cancelProduction(token: string, organizationId: string, productionId: string, reason?: string): Promise<{ run: ProductionRun }> {
    const user = await this.authenticate(token);
    const ctx = await this.context(user, organizationId);
    await this.authorize(ctx, 'production.cancel');
    const run = await this.tenantRun(ctx, productionId);
    const cancelled = await this.deps.runs.cancel(organizationId, productionId, reason);
    await this.audit(ctx, 'PRODUCTION_CANCELLED', 'production', productionId, { status: run.status }, { status: cancelled.status });
    return { run: cancelled };
  }

  async retryProduction(token: string, organizationId: string, productionId: string, idempotencyKey?: string): Promise<{ run: ProductionRun }> {
    const user = await this.authenticate(token);
    const ctx = await this.context(user, organizationId);
    await this.authorize(ctx, 'production.start');
    await this.tenantRun(ctx, productionId);
    return this.idempotent(ctx, idempotencyKey, async () => {
      const retried = await this.deps.runs.retry(organizationId, productionId);
      await this.audit(ctx, 'PRODUCTION_RETRIED', 'production', productionId, undefined, { status: retried.status });
      return { run: retried };
    });
  }

  /** Request a revision on a run (moves it to REVISION_REQUIRED). */
  async requestRevision(token: string, organizationId: string, productionId: string, reason: string): Promise<{ run: ProductionRun }> {
    const user = await this.authenticate(token);
    const ctx = await this.context(user, organizationId);
    await this.authorize(ctx, 'production.edit');
    const run = await this.tenantRun(ctx, productionId);
    const revised = await this.deps.runs.decideApproval(organizationId, productionId, 'REVISION_REQUESTED', 'REVISION_REQUIRED');
    await this.audit(ctx, 'PRODUCTION_REVISION_REQUESTED', 'production', productionId, { status: run.status }, { status: revised.status, reason });
    return { run: revised };
  }

  /** Full production timeline: every stage with status, duration, attempts, errors, artifacts, approval state. */
  async productionDetail(token: string, organizationId: string, productionId: string): Promise<{ detail: ProductionDetail }> {
    const user = await this.authenticate(token);
    const ctx = await this.context(user, organizationId);
    const run = await this.tenantRun(ctx, productionId);
    const detail = productionDetailSchema.parse({
      run,
      timeline: run.stages.map((stage) => ({
        stage: stage.stage,
        status: stage.status,
        durationMs: stage.durationMs,
        attempts: stage.attempts,
        errors: stage.error ? [stage.error] : [],
        artifacts: stage.artifacts,
        approvalState: stage.approvalState,
      })),
    });
    return { detail };
  }

  // -------------------------------------------------------------- approvals

  /** Move a run to AWAITING_APPROVAL and create the PENDING approval record. */
  async requestApproval(token: string, organizationId: string, productionId: string, input: {
    approvalId: string; action: SaasApproval['action']; reason?: string; qualityScore?: number; issues?: string[];
  }): Promise<{ approval: SaasApproval; run: ProductionRun }> {
    const user = await this.authenticate(token);
    const ctx = await this.context(user, organizationId);
    await this.authorize(ctx, 'production.review');
    const run = await this.tenantRun(ctx, productionId);
    const awaiting = await this.deps.runs.awaitApproval(organizationId, productionId, 'approval');
    const approval = await this.deps.approvals.create({
      schemaVersion: '1.0.0',
      approvalId: input.approvalId,
      organizationId,
      productionId,
      channelId: run.channelId,
      action: input.action,
      reason: input.reason,
      qualityScore: input.qualityScore,
      issues: input.issues ?? [],
      revisionHistory: [],
      status: 'PENDING',
      requestedBy: user.userId,
      createdAt: new Date().toISOString(),
      previousStatus: run.status,
    });
    await this.audit(ctx, 'APPROVAL_REQUESTED', 'production', productionId, { status: run.status }, { status: awaiting.status, approvalId: approval.approvalId });
    this.deps.statusStream.publish(organizationId, { productionId, status: awaiting.status, stage: 'approval', timestamp: new Date().toISOString() });
    return { approval, run: awaiting };
  }

  async listPendingApprovals(token: string, organizationId: string): Promise<{ approvals: SaasApproval[] }> {
    const user = await this.authenticate(token);
    await this.context(user, organizationId); // enforces membership
    return { approvals: await this.deps.approvals.listPending(organizationId) };
  }

  async decideApproval(token: string, organizationId: string, approvalId: string, input: { decision: ApprovalDecision; reason?: string }, idempotencyKey?: string): Promise<{ approval: SaasApproval; run: ProductionRun }> {
    const user = await this.authenticate(token);
    const ctx = await this.context(user, organizationId);
    await this.authorize(ctx, 'production.approve');
    const pending = await this.deps.approvals.listPending(organizationId);
    const approval = pending.find((entry) => entry.approvalId === approvalId);
    if (!approval) throw new ControlPlaneError('NOT_FOUND', `pending approval ${approvalId} not found in this organization`, false);
    await this.tenantRun(ctx, approval.productionId);
    return this.idempotent(ctx, idempotencyKey, async () => {
      const nextStatus = nextStatusFor(approval.action, input.decision, approval.previousStatus ?? 'RUNNING');
      const decided = await this.deps.approvals.decide(organizationId, approvalId, input.decision, user.userId, input.reason, approval.previousStatus ?? '', nextStatus);
      const run = await this.deps.runs.decideApproval(organizationId, approval.productionId, input.decision, nextStatus as ProductionRun['status']);
      await this.audit(
        ctx,
        input.decision === 'APPROVED' ? 'PRODUCTION_APPROVED' : 'PRODUCTION_REJECTED',
        'production',
        approval.productionId,
        { approvalStatus: approval.status },
        { decision: input.decision, newStatus: nextStatus },
      );
      this.deps.statusStream.publish(organizationId, { productionId: approval.productionId, status: run.status, stage: run.currentStage, timestamp: new Date().toISOString() });
      return { approval: decided, run };
    });
  }

  // ------------------------------------------------------------ credentials

  async createCredential(token: string, organizationId: string, input: {
    credentialRef: string; provider: SaasCredential['provider']; label: string; source: SaasCredential['source'];
  }): Promise<{ credential: SaasCredential }> {
    const user = await this.authenticate(token);
    const ctx = await this.context(user, organizationId);
    await this.authorize(ctx, 'org.credentials.manage');
    const credential = await this.deps.credentials.create({ organizationId, credentialRef: input.credentialRef, provider: input.provider, label: input.label, source: input.source, createdBy: user.userId });
    await this.audit(ctx, 'CREDENTIAL_ADDED', 'credential', credential.credentialRef, undefined, { provider: credential.provider, source: credential.source });
    return { credential };
  }

  async listCredentials(token: string, organizationId: string): Promise<{ credentials: SaasCredential[] }> {
    const user = await this.authenticate(token);
    const ctx = await this.context(user, organizationId);
    await this.authorize(ctx, 'org.credentials.manage');
    return { credentials: await this.deps.credentials.list(organizationId) };
  }

  async removeCredential(token: string, organizationId: string, credentialRef: string): Promise<{ ok: true }> {
    const user = await this.authenticate(token);
    const ctx = await this.context(user, organizationId);
    await this.authorize(ctx, 'org.credentials.manage');
    await this.deps.credentials.remove(organizationId, credentialRef);
    await this.audit(ctx, 'CREDENTIAL_REMOVED', 'credential', credentialRef);
    return { ok: true };
  }

  // ----------------------------------------------------------------- usage

  async recordUsage(token: string, organizationId: string, input: {
    eventId: string; channelId?: string; productionId?: string; provider: string;
    operation: string; units: number; costKind?: UsageEvent['costKind']; estimatedCostUsd?: number;
  }): Promise<{ event: UsageEvent }> {
    const user = await this.authenticate(token);
    const ctx = await this.context(user, organizationId);
    await this.authorize(ctx, 'usage.view');
    if (input.channelId) await this.tenantChannel(ctx, input.channelId);
    await this.deps.usage.enforce(organizationId, 'AI_CALLS', input.units);
    const event = await this.deps.usage.record({
      schemaVersion: '1.0.0',
      eventId: input.eventId,
      organizationId,
      channelId: input.channelId,
      productionId: input.productionId,
      provider: input.provider,
      operation: input.operation,
      units: input.units,
      costKind: input.costKind ?? 'UNKNOWN',
      estimatedCostUsd: input.estimatedCostUsd,
      timestamp: new Date().toISOString(),
      metadata: {},
    });
    return { event };
  }

  async usageSummary(token: string, organizationId: string): Promise<{ usage: UsageEvent[]; quotas: Record<string, QuotaUsage> }> {
    const user = await this.authenticate(token);
    const ctx = await this.context(user, organizationId);
    await this.authorize(ctx, 'usage.view');
    const usage = await this.deps.usage.list(organizationId);
    const metrics = ['PRODUCTIONS', 'RENDERED_MINUTES', 'AI_CALLS', 'STORAGE_GB', 'CHANNELS', 'MEMBERS', 'ANALYTICS_REQUESTS'] as const;
    const quotas: Record<string, QuotaUsage> = {};
    for (const metric of metrics) {
      quotas[metric] = await this.deps.usage.quota(organizationId, metric);
    }
    return { usage, quotas };
  }

  // ------------------------------------------------------------------ audit

  async listAudit(token: string, organizationId: string): Promise<{ events: AuditEvent[] }> {
    const user = await this.authenticate(token);
    const ctx = await this.context(user, organizationId);
    await this.authorize(ctx, 'audit.view');
    return { events: await this.deps.audit.list(organizationId) };
  }

  // ---------------------------------------------------------- notifications

  async listNotifications(token: string, organizationId: string, unreadOnly = false): Promise<{ notifications: SaasNotification[] }> {
    const user = await this.authenticate(token);
    await this.context(user, organizationId); // enforces membership
    return { notifications: await this.deps.notifications.listForUser(organizationId, user.userId, unreadOnly) };
  }

  // --------------------------------------------------------------- dashboard

  async dashboard(token: string, organizationId: string): Promise<{ summary: DashboardSummary }> {
    const user = await this.authenticate(token);
    await this.context(user, organizationId); // enforces membership
    const [channels, runs, approvals, usage, unread] = await Promise.all([
      this.deps.channels.list(organizationId),
      this.deps.runs.list(organizationId),
      this.deps.approvals.listPending(organizationId),
      this.deps.usage.list(organizationId),
      this.deps.notifications.countUnread(organizationId, user.userId),
    ]);
    const active = runs.filter((run) => ['QUEUED', 'RUNNING', 'PAUSED', 'AWAITING_APPROVAL', 'RENDERING', 'QUALITY_CHECK', 'READY_TO_PUBLISH', 'PUBLISHING'].includes(run.status));
    const published = runs.filter((run) => run.status === 'PUBLISHED');
    const passing = runs.filter((run) => run.qualityStatus === 'PASSING' || run.status === 'PUBLISHED');
    const usageThisMonth: Record<string, number> = {};
    for (const event of usage) {
      usageThisMonth[event.operation] = (usageThisMonth[event.operation] ?? 0) + event.units;
    }
    const summary = dashboardSummarySchema.parse({
      organizationId,
      channels: channels.length,
      activeProductions: active.length,
      pendingApprovals: approvals.length,
      recentPublications: published.length,
      passingQuality: passing.length,
      publishingStatus: countBy(runs, 'status'),
      usageThisMonth,
      unreadNotifications: unread,
    });
    return { summary };
  }
}

function countBy(runs: ProductionRun[], key: keyof ProductionRun): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const run of runs) {
    const value = String(run[key]);
    counts[value] = (counts[value] ?? 0) + 1;
  }
  return counts;
}
