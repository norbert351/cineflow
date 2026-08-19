/**
 * Live integration test: repositories against the real Postgres.
 * Verifies persistence AND tenant isolation through the repository layer
 * (the same path the ControlPlane uses in production).
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Database } from './db.js';
import { PostgresRepositories } from './repositories.js';

const DB_CONFIG = {
  host: process.env.CINEFLOW_PG_HOST ?? '127.0.0.1',
  port: Number(process.env.CINEFLOW_PG_PORT ?? 5434),
  database: process.env.CINEFLOW_PG_DATABASE ?? 'cineflow',
  user: process.env.CINEFLOW_PG_USER ?? 'cineflow_app',
  password: process.env.CINEFLOW_PG_PASSWORD ?? 'cineflow_app_2026',
};

describe('postgres repositories', () => {
  let db: Database;
  let repo: PostgresRepositories;

  const stamp = Date.now().toString(36);
  const orgA = `it-org-a-${stamp}`;
  const orgB = `it-org-b-${stamp}`;
  const userA = `it-user-a-${stamp}`;
  const userB = `it-user-b-${stamp}`;

  beforeAll(async () => {
    db = new Database(DB_CONFIG);
    repo = new PostgresRepositories(db);
    // Seed users + orgs via repositories.
    await repo.users.create({ schemaVersion: '1.0.0', userId: userA, email: `a-${stamp}@it.test`, displayName: 'A', accountStatus: 'ACTIVE', createdAt: new Date().toISOString() });
    await repo.users.create({ schemaVersion: '1.0.0', userId: userB, email: `b-${stamp}@it.test`, displayName: 'B', accountStatus: 'ACTIVE', createdAt: new Date().toISOString() });
    await repo.organizations.create({ schemaVersion: '1.0.0', organizationId: orgA, name: 'IT Org A', ownerUserId: userA, createdAt: new Date().toISOString(), status: 'ACTIVE' });
    await repo.organizations.create({ schemaVersion: '1.0.0', organizationId: orgB, name: 'IT Org B', ownerUserId: userB, createdAt: new Date().toISOString(), status: 'ACTIVE' });
    await repo.memberships.add({ organizationId: orgA, userId: userA, role: 'OWNER', joinedAt: new Date().toISOString() });
    await repo.memberships.add({ organizationId: orgB, userId: userB, role: 'OWNER', joinedAt: new Date().toISOString() });
  });

  afterAll(async () => {
    await db.end();
  });

  it('persists users, organizations, memberships', async () => {
    const user = await repo.users.get(userA);
    expect(user?.userId).toBe(userA);
    const org = await repo.organizations.get(orgA);
    expect(org?.organizationId).toBe(orgA);
    const members = await repo.memberships.list(orgA);
    expect(members.some((m) => m.userId === userA && m.role === 'OWNER')).toBe(true);
  });

  it('persists channels + projects with tenant ownership', async () => {
    const channel = await repo.channels.create({
      schemaVersion: '1.0.0', channelId: `ch-a-${stamp}`, organizationId: orgA, name: 'Deep Currents',
      niche: 'documentary', language: 'en', status: 'ACTIVE', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
    });
    expect(channel.channelId).toBe(`ch-a-${stamp}`);
    const fetched = await repo.channels.get(orgA, `ch-a-${stamp}`);
    expect(fetched?.name).toBe('Deep Currents');

    await repo.projects.create({
      schemaVersion: '1.0.0', projectId: `pj-a-${stamp}`, organizationId: orgA, channelId: `ch-a-${stamp}`,
      name: 'Season 1', kind: 'SERIES', status: 'ACTIVE', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
    });
    const projects = await repo.projects.list(orgA);
    expect(projects.some((p) => p.projectId === `pj-a-${stamp}`)).toBe(true);
  });

  it('persists production runs across a lifecycle', async () => {
    const run = await repo.runs.create({
      productionId: `prod-a-${stamp}`, organizationId: orgA, channelId: `ch-a-${stamp}`,
      projectId: `pj-a-${stamp}`, topic: 'Why Humans Could Never Live Like Sharks', workflow: 'standard', tenantOwner: orgA,
    });
    expect(run.status).toBe('DRAFT');
    const started = await repo.runs.start(orgA, run.productionId);
    expect(started.status).toBe('RUNNING');
    const paused = await repo.runs.pause(orgA, run.productionId);
    expect(paused.status).toBe('PAUSED');
    const resumed = await repo.runs.resume(orgA, run.productionId);
    expect(resumed.status).toBe('RUNNING');
    const cancelled = await repo.runs.cancel(orgA, run.productionId, 'done testing');
    expect(cancelled.status).toBe('CANCELLED');
  });

  it('ENFORCES tenant isolation: org B can never see org A data', async () => {
    // Org A created a production above; org B must see zero rows of it.
    const bRuns = await repo.runs.list(orgB);
    expect(bRuns.some((r) => r.productionId === `prod-a-${stamp}`)).toBe(false);
    // Org B cannot fetch org A's channel.
    const bChannel = await repo.channels.get(orgB, `ch-a-${stamp}`);
    expect(bChannel).toBeUndefined();
    // Org B cannot fetch org A's project.
    const bProject = await repo.projects.get(orgB, `pj-a-${stamp}`);
    expect(bProject).toBeUndefined();
    // Cross-tenant write at the SQL layer: the transaction runs as org B but
    // attempts to insert a row owned by org A → RLS WITH CHECK must reject.
    await expect(
      db.tx({ organizationId: orgB, userId: userB }, (q) =>
        q`
          INSERT INTO productions (organization_id, production_id, channel_id, topic, status, tenant_owner)
          VALUES (${orgA}, 'prod-hack', 'ch-a', 'HACK', 'DRAFT', ${orgB})
        `),
    ).rejects.toThrow();
    // And org B can never READ org A rows through the same layer.
    const bView = await db.tx({ organizationId: orgB, userId: userB }, (q) =>
      q<Array<{ n: number }>>`SELECT count(*) AS n FROM productions WHERE production_id = ${`prod-a-${stamp}`}`);
    expect(Number(bView[0]?.n ?? 0)).toBe(0);
  });

  it('records usage, audit, notifications, idempotency within the tenant', async () => {
    await repo.usage.record({
      schemaVersion: '1.0.0', eventId: `use-${stamp}`, organizationId: orgA, provider: 'llm',
      operation: 'AI_CALLS', units: 3, costKind: 'ESTIMATED', timestamp: new Date().toISOString(), metadata: {},
    });
    const usage = await repo.usage.list(orgA);
    expect(usage.some((u) => u.eventId === `use-${stamp}`)).toBe(true);
    const bUsage = await repo.usage.list(orgB);
    expect(bUsage.some((u) => u.eventId === `use-${stamp}`)).toBe(false);

    await repo.audit.record({ organizationId: orgA, userId: userA, action: 'channel.created', resource: 'channel', resourceId: `ch-a-${stamp}` });
    const audit = await repo.audit.list(orgA);
    expect(audit.some((a) => a.action === 'channel.created')).toBe(true);

    await repo.notifications.notify({ organizationId: orgA, userId: userA, event: 'PRODUCTION_COMPLETED', title: 'Video ready', productionId: `prod-a-${stamp}` });
    const unread = await repo.notifications.countUnread(orgA, userA);
    expect(unread).toBeGreaterThan(0);
    const bUnread = await repo.notifications.countUnread(orgB, userA);
    expect(bUnread).toBe(0);

    await repo.idempotency.set(orgA, `idem-${stamp}`, `prod-a-${stamp}`);
    const got = await repo.idempotency.get(orgA, `idem-${stamp}`);
    expect(got?.resourceId).toBe(`prod-a-${stamp}`);
    const bGot = await repo.idempotency.get(orgB, `idem-${stamp}`);
    expect(bGot).toBeUndefined();
  });
});
