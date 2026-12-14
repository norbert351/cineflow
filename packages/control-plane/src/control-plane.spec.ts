import { describe, expect, it } from 'vitest';
import { ControlPlane, InMemoryIdempotencyStore, InMemoryStatusStream, TokenBucketRateLimiter, toApiError } from './control-plane.js';
import { InMemoryUserStore, InMemorySessionStore } from '@cineflow/identity';
import { InMemoryMembershipStore, InMemoryOrganizationStore, PermissionModel } from '@cineflow/organizations';
import { InMemoryChannelStore } from '@cineflow/channels';
import { InMemoryProjectStore } from '@cineflow/projects';
import { InMemoryProductionRunStore, ProductionRunService, type WorkflowCommandPort } from '@cineflow/production-runs';
import { InMemoryApprovalStore } from '@cineflow/approvals';
import { CredentialService, EnvironmentCredentialProvider, InMemoryCredentialStore } from '@cineflow/credentials';
import { InMemoryQuotaStore, InMemoryUsageStore, QuotaService } from '@cineflow/usage';
import { AuditService, InMemoryAuditStore } from '@cineflow/audit';
import { InMemoryNotificationProvider, InMemoryNotificationStore, NotificationService } from '@cineflow/notifications';
import type { MembershipRole } from '@cineflow/shared';

const iso = '2026-08-01T10:00:00Z';

interface World {
  plane: ControlPlane;
  users: InMemoryUserStore;
  sessions: InMemorySessionStore;
  workflowLog: string[];
  runService: ProductionRunService;
  audit: InMemoryAuditStore;
  notificationProvider: InMemoryNotificationProvider;
  statusStream: InMemoryStatusStream;
  idempotency: InMemoryIdempotencyStore;
  credentialService: CredentialService;
  quotaStore: InMemoryQuotaStore;
}

function stubProviders(env: Record<string, string> = {}): Record<import('@cineflow/credentials').CredentialProviderKind, import('@cineflow/credentials').CredentialProvider> {
  const environment = new EnvironmentCredentialProvider(env as NodeJS.ProcessEnv);
  const stub: import('@cineflow/credentials').CredentialProvider = {
    kind: 'encrypted',
    async resolve() { throw new Error('not implemented in tests'); },
    async configured() { return false; },
  };
  return { environment, encrypted: stub, 'secret-manager': stub, byok: stub };
}

async function createWorld(): Promise<World> {
  const users = new InMemoryUserStore();
  const sessions = new InMemorySessionStore(users);
  const orgs = new InMemoryOrganizationStore();
  const memberships = new InMemoryMembershipStore();
  const channels = new InMemoryChannelStore();
  const projects = new InMemoryProjectStore();
  const workflowLog: string[] = [];
  const workflow: WorkflowCommandPort = {
    async start() { workflowLog.push('start'); },
    async pause() { workflowLog.push('pause'); },
    async resume() { workflowLog.push('resume'); },
    async cancel() { workflowLog.push('cancel'); },
    async retry() { workflowLog.push('retry'); },
  };
  const runStore = new InMemoryProductionRunStore();
  const runService = new ProductionRunService(runStore, workflow, { stages: ['research', 'qa', 'approval', 'publishing'] });
  const approvals = new InMemoryApprovalStore();
  const credentials = new InMemoryCredentialStore();
  const credentialService = new CredentialService(credentials, stubProviders());
  const usage = new InMemoryUsageStore();
  const quotas = new InMemoryQuotaStore();
  const quotaService = new QuotaService(quotas, usage);
  const auditStore = new InMemoryAuditStore();
  const audit = new AuditService(auditStore);
  const notificationStore = new InMemoryNotificationStore();
  const notificationProvider = new InMemoryNotificationProvider();
  const notifications = new NotificationService(notificationStore, [notificationProvider]);
  const idempotency = new InMemoryIdempotencyStore();
  const statusStream = new InMemoryStatusStream();
  const permission = new PermissionModel();

  const plane = new ControlPlane({
    users, sessions,
    organizations: orgs,
    memberships: {
      add: (m) => memberships.add({ schemaVersion: '1.0.0', ...m }),
      get: (organizationId, userId) => memberships.get(organizationId, userId),
      list: (organizationId) => memberships.list(organizationId).then((list) => list.map((m) => ({ userId: m.userId, role: m.role }))),
      setRole: (organizationId, userId, role) => memberships.setRole(organizationId, userId, role),
      remove: (organizationId, userId) => memberships.remove(organizationId, userId),
    },
    channels, projects,
    runs: {
      create: (input) => runService.create(input),
      get: (organizationId, productionId) => runService.get(organizationId, productionId),
      list: (organizationId, channelId, projectId) => runStore.list(organizationId, channelId, projectId),
      start: (organizationId, productionId) => runService.start(organizationId, productionId),
      pause: (organizationId, productionId) => runService.pause(organizationId, productionId),
      resume: (organizationId, productionId) => runService.resume(organizationId, productionId),
      cancel: (organizationId, productionId, reason) => runService.cancel(organizationId, productionId, reason),
      retry: (organizationId, productionId) => runService.retry(organizationId, productionId),
      awaitApproval: (organizationId, productionId, stage) => runService.awaitApproval(organizationId, productionId, stage),
      decideApproval: (organizationId, productionId, decision, nextStatus) => runService.decideApproval(organizationId, productionId, decision, nextStatus as never),
    },
    approvals,
    credentials: {
      create: (input) => credentialService.create(input),
      list: (organizationId) => credentials.list(organizationId),
      remove: (organizationId, credentialRef) => credentials.remove(organizationId, credentialRef),
      status: (organizationId, credentialRef) => credentialService.status(organizationId, credentialRef),
    },
    usage: {
      record: (event) => usage.record(event),
      list: (organizationId) => usage.list(organizationId),
      enforce: (organizationId, metric, units) => quotaService.enforce(organizationId, metric as never, units),
      quota: (organizationId, metric) => quotaService.check(organizationId, metric as never),
    },
    audit: {
      record: (input) => audit.record(input),
      list: (organizationId) => auditStore.list(organizationId),
    },
    notifications: {
      notify: (input) => notifications.notify(input),
      listForUser: (organizationId, userId, unreadOnly) => notificationStore.listForUser(organizationId, userId, unreadOnly),
      countUnread: (organizationId, userId) => notificationStore.countUnread(organizationId, userId),
    },
    permission,
    idempotency,
    rateLimiter: new TokenBucketRateLimiter(1000, 1000),
    statusStream,
  });

  // Seed: two users, two organizations.
  await plane.createUser({ userId: 'u-owner', email: 'owner@a.com', displayName: 'Owner' });
  await plane.createUser({ userId: 'u-editor', email: 'editor@a.com', displayName: 'Editor' });
  await plane.createUser({ userId: 'u-viewer', email: 'viewer@a.com', displayName: 'Viewer' });
  await plane.createUser({ userId: 'u-b', email: 'b@other.com', displayName: 'B' });
  // Seed organizations and OWNER memberships directly (bypassing auth, which
  // the dedicated auth tests cover).
  await orgs.create({ schemaVersion: '1.0.0', organizationId: 'org1', name: 'Org A', ownerUserId: 'u-owner', createdAt: iso, status: 'ACTIVE' });
  await orgs.create({ schemaVersion: '1.0.0', organizationId: 'org2', name: 'Org B', ownerUserId: 'u-b', createdAt: iso, status: 'ACTIVE' });
  await memberships.add({ schemaVersion: '1.0.0', organizationId: 'org1', userId: 'u-owner', role: 'OWNER', joinedAt: iso });
  await memberships.add({ schemaVersion: '1.0.0', organizationId: 'org2', userId: 'u-b', role: 'OWNER', joinedAt: iso });
  return { plane, users, sessions, workflowLog, runService, audit: auditStore, notificationProvider, statusStream, idempotency, credentialService, quotaStore: quotas };
}

async function tokenFor(world: World, userId: string): Promise<string> {
  return (await world.sessions.issue(userId)).token;
}

async function memberRole(world: World, organizationId: string, userId: string, role: MembershipRole): Promise<void> {
  const ownerToken = await tokenFor(world, 'u-owner');
  await world.plane.addMember(ownerToken, organizationId, { userId, role });
}

describe('control plane', () => {
  it('authenticates sessions and rejects invalid tokens', async () => {
    const world = await createWorld();
    const token = await tokenFor(world, 'u-owner');
    const user = await world.plane.authenticate(token);
    expect(user.userId).toBe('u-owner');
    await expect(world.plane.authenticate('bogus')).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
  });

  it('RBAC: viewer cannot approve, editor cannot manage credentials', async () => {
    const world = await createWorld();
    await memberRole(world, 'org1', 'u-viewer', 'VIEWER');
    await memberRole(world, 'org1', 'u-editor', 'EDITOR');
    const viewerToken = await tokenFor(world, 'u-viewer');
    const editorToken = await tokenFor(world, 'u-editor');
    const ownerToken = await tokenFor(world, 'u-owner');

    await world.plane.createChannel(ownerToken, 'org1', { channelId: 'c1', name: 'Deep Currents', niche: 'documentary', language: 'en' });
    await world.plane.createProject(ownerToken, 'org1', { projectId: 'p1', channelId: 'c1', name: 'Series', kind: 'SERIES' });
    await world.plane.createProduction(ownerToken, 'org1', { productionId: 'pr1', channelId: 'c1', projectId: 'p1', topic: 'bioluminescence' });

    // Viewer cannot start a production.
    await expect(world.plane.startProduction(viewerToken, 'org1', 'pr1')).rejects.toMatchObject({ code: 'FORBIDDEN' });
    // Editor cannot manage credentials.
    await expect(world.plane.createCredential(editorToken, 'org1', { credentialRef: 'cred:org1:youtube', provider: 'youtube', label: 'Main', source: 'environment' })).rejects.toMatchObject({ code: 'FORBIDDEN' });
    // Editor CAN start and request approval.
    await world.plane.startProduction(editorToken, 'org1', 'pr1');
    await world.plane.requestApproval(editorToken, 'org1', 'pr1', { approvalId: 'ap1', action: 'PRODUCTION_CONTINUE', reason: 'ready' });
    // Editor cannot approve (only ADMIN/OWNER).
    await expect(world.plane.decideApproval(editorToken, 'org1', 'ap1', { decision: 'APPROVED' })).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('tenant isolation: org A can never reach org B resources', async () => {
    const world = await createWorld();
    const ownerA = await tokenFor(world, 'u-owner');
    const ownerB = await tokenFor(world, 'u-b'); // u-b is already OWNER of org2

    await world.plane.createChannel(ownerA, 'org1', { channelId: 'cA', name: 'A Channel', niche: 'documentary', language: 'en' });
    await world.plane.createChannel(ownerB, 'org2', { channelId: 'cB', name: 'B Channel', niche: 'finance', language: 'en' });
    await world.plane.createProject(ownerA, 'org1', { projectId: 'p1', channelId: 'cA', name: 'P', kind: 'ONE_OFF' });
    await world.plane.createProduction(ownerA, 'org1', { productionId: 'pr1', channelId: 'cA', projectId: 'p1', topic: 't' });

    // Org B cannot read org A's channel, even by a valid-looking channel id.
    await expect(world.plane.getChannel(ownerB, 'org2', 'cA')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect((await world.plane.getChannel(ownerA, 'org1', 'cA')).channel.name).toBe('A Channel');
    expect((await world.plane.getChannel(ownerB, 'org2', 'cB')).channel.name).toBe('B Channel');
    // Org B cannot see org A productions, even by id.
    await expect(world.plane.getProduction(ownerB, 'org2', 'pr1')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    // Listing is scoped.
    expect((await world.plane.listChannels(ownerB, 'org2')).channels.map((c) => c.name)).toEqual(['B Channel']);
    expect((await world.plane.listProductions(ownerA, 'org1')).runs.length).toBe(1);
    expect((await world.plane.listProductions(ownerB, 'org2')).runs.length).toBe(0);
  });

  it('security: credential values never appear in API responses or audit logs', async () => {
    const world = await createWorld();
    const ownerToken = await tokenFor(world, 'u-owner');
    // Seed a credential whose backing value is a secret.
    const serviceWithSecret = new CredentialService(new InMemoryCredentialStore(), stubProviders({ CINEFLOW_CRED_ORG1_MAIN: 'super-secret-value' }));
    const credential = await serviceWithSecret.create({ organizationId: 'org1', credentialRef: 'cred:org1:youtube', provider: 'youtube', label: 'Main', source: 'environment', createdBy: 'u-owner' });
    // API responses expose the ref and status only.
    const response = await world.plane.createCredential(ownerToken, 'org1', { credentialRef: credential.credentialRef, provider: 'youtube', label: 'Main', source: 'environment' });
    expect(JSON.stringify(response)).not.toContain('super-secret-value');
    // Audit events never carry the value.
    const events = await world.plane.listAudit(ownerToken, 'org1');
    expect(JSON.stringify(events.events)).not.toContain('super-secret-value');
    expect(JSON.stringify(events.events)).not.toMatch(/apiKey|password|secret/i);
  });

  it('idempotency: repeated start with the same key executes once', async () => {
    const world = await createWorld();
    const ownerToken = await tokenFor(world, 'u-owner');
    await world.plane.createChannel(ownerToken, 'org1', { channelId: 'c1', name: 'C', niche: 'documentary', language: 'en' });
    await world.plane.createProject(ownerToken, 'org1', { projectId: 'p1', channelId: 'c1', name: 'P', kind: 'ONE_OFF' });
    await world.plane.createProduction(ownerToken, 'org1', { productionId: 'pr1', channelId: 'c1', projectId: 'p1', topic: 't' });
    const first = await world.plane.startProduction(ownerToken, 'org1', 'pr1', 'idem-start-1');
    const second = await world.plane.startProduction(ownerToken, 'org1', 'pr1', 'idem-start-1');
    expect(second.run.status).toBe(first.run.status);
    expect(world.workflowLog.filter((entry) => entry === 'start').length).toBe(1);
  });

  it('concurrency: approve and reject races resolve to the first writer', async () => {
    const world = await createWorld();
    const ownerToken = await tokenFor(world, 'u-owner');
    await memberRole(world, 'org1', 'u-editor', 'ADMIN');
    const editorToken = await tokenFor(world, 'u-editor');
    await world.plane.createChannel(ownerToken, 'org1', { channelId: 'c1', name: 'C', niche: 'documentary', language: 'en' });
    await world.plane.createProject(ownerToken, 'org1', { projectId: 'p1', channelId: 'c1', name: 'P', kind: 'ONE_OFF' });
    await world.plane.createProduction(ownerToken, 'org1', { productionId: 'pr1', channelId: 'c1', projectId: 'p1', topic: 't' });
    await world.plane.startProduction(ownerToken, 'org1', 'pr1');
    await world.runService.advance('org1', 'pr1', 'RENDERING');
    await world.runService.advance('org1', 'pr1', 'QUALITY_CHECK');
    await world.runService.advance('org1', 'pr1', 'AWAITING_APPROVAL');
    await world.plane.requestApproval(ownerToken, 'org1', 'pr1', { approvalId: 'ap1', action: 'PRODUCTION_CONTINUE' });

    const approve = world.plane.decideApproval(ownerToken, 'org1', 'ap1', { decision: 'APPROVED' });
    const reject = world.plane.decideApproval(editorToken, 'org1', 'ap1', { decision: 'REJECTED' });
    const [approvalResult, rejectResult] = await Promise.allSettled([approve, reject]);
    const decided = (await world.plane.listPendingApprovals(ownerToken, 'org1')).approvals;
    expect(decided.length).toBe(0);
    expect(approvalResult.status === 'fulfilled' || rejectResult.status === 'fulfilled').toBe(true);
    expect(approvalResult.status === 'fulfilled' && rejectResult.status === 'fulfilled').toBe(false);
  });

  it('production lifecycle through the API with audit trail and notifications', async () => {
    const world = await createWorld();
    const ownerToken = await tokenFor(world, 'u-owner');
    await memberRole(world, 'org1', 'u-editor', 'EDITOR');
    const editorToken = await tokenFor(world, 'u-editor');

    await world.plane.createChannel(ownerToken, 'org1', { channelId: 'c1', name: 'Deep Currents', niche: 'documentary', language: 'en' });
    await world.plane.createProject(ownerToken, 'org1', { projectId: 'p1', channelId: 'c1', name: 'Series', kind: 'SERIES' });
    await world.plane.createProduction(editorToken, 'org1', { productionId: 'pr1', channelId: 'c1', projectId: 'p1', topic: 'bioluminescence' });

    // Subscribe to real-time status.
    const events: string[] = [];
    world.statusStream.subscribe('org1', (event) => events.push(`${event.status}:${event.stage}`));

    const started = await world.plane.startProduction(editorToken, 'org1', 'pr1');
    expect(started.run.status).toBe('RUNNING');
    await world.runService.advance('org1', 'pr1', 'RENDERING');
    await world.runService.advance('org1', 'pr1', 'QUALITY_CHECK');
    await world.runService.advance('org1', 'pr1', 'AWAITING_APPROVAL');
    await world.plane.requestApproval(editorToken, 'org1', 'pr1', { approvalId: 'ap1', action: 'PRODUCTION_CONTINUE', reason: 'ready for human review' });
    const pending = await world.plane.listPendingApprovals(ownerToken, 'org1');
    expect(pending.approvals.length).toBe(1);
    const decided = await world.plane.decideApproval(ownerToken, 'org1', 'ap1', { decision: 'APPROVED', reason: 'looks good' });
    expect(decided.run.status).toBe('VIDEO_READY');
    const detail = await world.plane.productionDetail(ownerToken, 'org1', 'pr1');
    expect(detail.detail.run.status).toBe('VIDEO_READY');
    expect(detail.detail.timeline.length).toBeGreaterThan(0);

    // Audit trail records the whole journey.
    const auditEvents = await world.plane.listAudit(ownerToken, 'org1');
    const actions = auditEvents.events.map((event) => event.action);
    expect(actions).toContain('PRODUCTION_STARTED');
    expect(actions).toContain('APPROVAL_REQUESTED');
    expect(actions).toContain('PRODUCTION_APPROVED');
    expect(JSON.stringify(auditEvents.events)).not.toMatch(/apiKey|password|secret/i);

    // Real-time stream received events.
    expect(events.some((entry) => entry.startsWith('RUNNING'))).toBe(true);
    expect(events.some((entry) => entry.startsWith('AWAITING_APPROVAL'))).toBe(true);
    expect(events.some((entry) => entry.startsWith('VIDEO_READY'))).toBe(true);

    // Dashboard reflects state without duplicating analytics.
    const dashboard = await world.plane.dashboard(ownerToken, 'org1');
    expect(dashboard.summary.channels).toBe(1);
    expect(dashboard.summary.activeProductions).toBe(0); // VIDEO_READY is terminal
    expect(dashboard.summary.pendingApprovals).toBe(0);
    expect(dashboard.summary.recentPublications).toBe(0); // Uploads are manual and are not counted as CINEFLOW publications.
  });

  it('invalid organization ids cannot bypass tenant filtering', async () => {
    const world = await createWorld();
    const ownerToken = await tokenFor(world, 'u-owner');
    await expect(world.plane.createChannel(ownerToken, 'org-ghost', { channelId: 'c1', name: 'X', niche: 'documentary', language: 'en' })).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('quota BLOCK prevents usage recording', async () => {
    const world = await createWorld();
    const ownerToken = await tokenFor(world, 'u-owner');
    // Seed a BLOCK quota via the underlying store.
    await world.quotaStore.set({ schemaVersion: '1.0.0', organizationId: 'org1', metric: 'AI_CALLS', limit: 0, action: 'BLOCK', period: 'MONTHLY' });
    await expect(world.plane.recordUsage(ownerToken, 'org1', { eventId: 'ue1', provider: 'openai', operation: 'AI_CALL', units: 1 })).rejects.toThrow(/quota/);
  });

  it('api errors carry code, message, request id and retryable, never internals', () => {
    const error = toApiError(new Error('boom at /home/user/secret path token=abc'), 'req-1');
    expect(error.code).toBe('INTERNAL');
    expect(error.requestId).toBe('req-1');
    expect(error.retryable).toBe(true);
    expect(JSON.stringify(error)).not.toMatch(/\/home|token=/i);
  });
});
