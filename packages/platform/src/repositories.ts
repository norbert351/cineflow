/**
 * Postgres-backed repositories implementing the Phase 15 store interfaces
 * (`ControlPlaneDependencies`). Every mutation runs inside a tenant-scoped
 * transaction so RLS is the enforced second security layer.
 *
 * The in-memory stores from Phase 15 (control-plane.ts) remain as the
 * reference behavior; these repositories are the persistent implementation
 * behind the SAME interfaces — no control-plane changes required.
 */
import type {
  AuditEvent, SaasApproval, SaasChannel, SaasCredential, SaasNotification, SaasOrganization,
  SaasProject, SaasUser, QuotaUsage, UsageEvent,
} from '@cineflow/shared';
import type { MembershipRole, ProductionRun, SaasSession } from '@cineflow/shared';
import { createHash } from 'node:crypto';
import { Database, type Query, type TenantContext } from './db.js';

// ---------------------------------------------------------------------------
// Row mapping helpers
// ---------------------------------------------------------------------------
interface UserRow { user_id: string; email: string; display_name: string | null; account_status: string; created_at: Date; }
function userFromRow(row: UserRow): SaasUser {
  return {
    schemaVersion: '1.0.0',
    userId: row.user_id,
    email: row.email,
    displayName: row.display_name ?? row.email,
    accountStatus: row.account_status as SaasUser['accountStatus'],
    createdAt: row.created_at.toISOString(),
  };
}

interface OrgRow { organization_id: string; name: string; owner_user_id: string; created_at: Date; }
function orgFromRow(row: OrgRow): SaasOrganization {
  return {
    schemaVersion: '1.0.0',
    organizationId: row.organization_id,
    name: row.name,
    ownerUserId: row.owner_user_id,
    createdAt: row.created_at.toISOString(),
    status: 'ACTIVE',
  };
}

interface ChannelRow {
  organization_id: string; channel_id: string; name: string; description: string | null;
  niche: string; language: string; audience: string | null; status: string; created_at: Date; updated_at: Date;
}
function channelFromRow(row: ChannelRow): SaasChannel {
  return {
    schemaVersion: '1.0.0',
    channelId: row.channel_id,
    organizationId: row.organization_id,
    name: row.name,
    description: row.description ?? undefined,
    niche: row.niche,
    language: row.language,
    audience: row.audience ?? undefined,
    status: row.status as SaasChannel['status'],
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

interface ProjectRow {
  organization_id: string; project_id: string; channel_id: string | null; name: string;
  kind: string; status: string; created_at: Date; updated_at: Date;
}
function projectFromRow(row: ProjectRow): SaasProject {
  return {
    schemaVersion: '1.0.0',
    projectId: row.project_id,
    organizationId: row.organization_id,
    channelId: row.channel_id ?? '',
    name: row.name,
    kind: (row.kind as SaasProject['kind']) ?? 'ONE_OFF',
    status: row.status as SaasProject['status'],
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

interface RunRow {
  organization_id: string; production_id: string; channel_id: string; project_id: string | null;
  topic: string; workflow: string; status: string; current_stage: string | null;
  requested_at: Date; started_at: Date | null; completed_at: Date | null; updated_at: Date;
  error_code: string | null; error_message: string | null; tenant_owner: string;
}
function runFromRow(row: RunRow): ProductionRun {
  return {
    schemaVersion: '1.0.0',
    productionId: row.production_id,
    organizationId: row.organization_id,
    channelId: row.channel_id,
    projectId: row.project_id ?? '',
    topic: row.topic,
    workflow: row.workflow,
    status: (row.status === 'WAITING_APPROVAL' ? 'AWAITING_APPROVAL' : row.status) as ProductionRun['status'],
    currentStage: row.current_stage ?? 'draft',
    createdAt: row.requested_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
    startedAt: row.started_at?.toISOString(),
    completedAt: row.completed_at?.toISOString(),
    revision: 0,
    tenantOwner: row.tenant_owner,
    stages: [],
    qualityStatus: 'UNKNOWN',
    error: row.error_message ?? undefined,
  };
}

// ---------------------------------------------------------------------------
// Repository: implements ControlPlaneDependencies
// ---------------------------------------------------------------------------

export class PostgresRepositories {
  constructor(private readonly db: Database) {}

  private ctx(organizationId?: string, userId?: string): TenantContext {
    return { organizationId, userId };
  }

  // ------------------------------------------------------------- users
  users = {
    create: async (user: SaasUser): Promise<SaasUser> => {
      await this.db.tx(this.ctx(undefined, user.userId), (q) =>
        q`
          INSERT INTO users (user_id, email, display_name, account_status)
          VALUES (${user.userId}, ${user.email}, ${user.displayName}, ${user.accountStatus})
          ON CONFLICT (user_id) DO UPDATE SET email = EXCLUDED.email
        `);
      return user;
    },
    get: async (userId: string): Promise<SaasUser | undefined> => {
      return await this.db.tx(this.ctx(undefined, userId), async (q) => {
        const rows = await q<UserRow[]>`SELECT user_id, email, display_name, account_status, created_at FROM users WHERE user_id = ${userId}`;
        return rows[0] ? userFromRow(rows[0]) : undefined;
      });
    },
  };

  // ------------------------------------------------------------- sessions
  sessions = {
    issue: async (userId: string, ttlMs = 7 * 24 * 3600 * 1000): Promise<{ token: string; session: SaasSession }> => {
      const token = crypto.randomUUID().replace(/-/g, '') + crypto.randomUUID().replace(/-/g, '');
      const tokenHash = sha256(token);
      const sessionId = crypto.randomUUID().replace(/-/g, '');
      const issuedAt = new Date();
      const expiresAt = new Date(issuedAt.getTime() + ttlMs);
      await this.db.tx(this.ctx(undefined, userId), (q) =>
        q`
          INSERT INTO sessions (session_id, user_id, token_hash, expires_at)
          VALUES (${sessionId}, ${userId}, ${tokenHash}, ${expiresAt})
        `);
      return { token, session: { schemaVersion: '1.0.0', sessionId, userId, issuedAt: issuedAt.toISOString(), expiresAt: expiresAt.toISOString(), revoked: false } };
    },
    validate: async (token: string): Promise<SaasUser | undefined> => {
      const tokenHash = sha256(token);
      return await this.db.tx(this.ctx(), async (q) => {
        const rows = await q<Array<UserRow & { expires_at: Date }>>`
          SELECT u.user_id, u.email, u.display_name, u.account_status, u.created_at
          FROM sessions s JOIN users u ON u.user_id = s.user_id
          WHERE s.token_hash = ${tokenHash} AND s.expires_at > now()
        `;
        return rows[0] ? userFromRow(rows[0]) : undefined;
      });
    },
    revoke: async (token: string): Promise<void> => {
      const tokenHash = sha256(token);
      await this.db.tx(this.ctx(), (q) => q`DELETE FROM sessions WHERE token_hash = ${tokenHash}`);
    },
  };

  // ------------------------------------------------------------- organizations
  organizations = {
    create: async (organization: SaasOrganization): Promise<SaasOrganization> => {
      await this.db.tx(this.ctx(organization.organizationId, organization.ownerUserId), (q) =>
        q`
          INSERT INTO organizations (organization_id, owner_user_id, name)
          VALUES (${organization.organizationId}, ${organization.ownerUserId}, ${organization.name})
        `);
      return organization;
    },
    get: async (organizationId: string): Promise<SaasOrganization | undefined> => {
      return await this.db.tx(this.ctx(organizationId), async (q) => {
        const rows = await q<OrgRow[]>`SELECT organization_id, name, owner_user_id, created_at FROM organizations WHERE organization_id = ${organizationId}`;
        return rows[0] ? orgFromRow(rows[0]) : undefined;
      });
    },
  };

  // ------------------------------------------------------------- memberships
  memberships = {
    add: async (m: { organizationId: string; userId: string; role: MembershipRole; joinedAt: string }): Promise<unknown> => {
      await this.db.tx(this.ctx(m.organizationId, m.userId), (q) =>
        q`
          INSERT INTO organization_members (organization_id, user_id, role, joined_at)
          VALUES (${m.organizationId}, ${m.userId}, ${m.role}, ${m.joinedAt})
          ON CONFLICT (organization_id, user_id) DO UPDATE SET role = EXCLUDED.role
        `);
      return { ok: true };
    },
    get: async (organizationId: string, userId: string): Promise<{ role: MembershipRole } | undefined> => {
      return await this.db.tx(this.ctx(organizationId, userId), async (q) => {
        const rows = await q<Array<{ role: MembershipRole }>>`
          SELECT role FROM organization_members WHERE organization_id = ${organizationId} AND user_id = ${userId}`;
        return rows[0];
      });
    },
    list: async (organizationId: string): Promise<Array<{ userId: string; role: MembershipRole }>> => {
      return await this.db.tx(this.ctx(organizationId), async (q) => {
        const rows = await q<Array<{ user_id: string; role: MembershipRole }>>`
          SELECT user_id, role FROM organization_members WHERE organization_id = ${organizationId}`;
        return rows.map((r) => ({ userId: r.user_id, role: r.role }));
      });
    },
    setRole: async (organizationId: string, userId: string, role: MembershipRole): Promise<unknown> => {
      await this.db.tx(this.ctx(organizationId, userId), (q) =>
        q`UPDATE organization_members SET role = ${role} WHERE organization_id = ${organizationId} AND user_id = ${userId}`);
      return { ok: true };
    },
    remove: async (organizationId: string, userId: string): Promise<void> => {
      await this.db.tx(this.ctx(organizationId, userId), (q) =>
        q`DELETE FROM organization_members WHERE organization_id = ${organizationId} AND user_id = ${userId}`);
    },
  };

  // ------------------------------------------------------------- channels
  channels = {
    create: async (channel: SaasChannel): Promise<SaasChannel> => {
      await this.db.tx(this.ctx(channel.organizationId), (q) =>
        q`
          INSERT INTO channels (organization_id, channel_id, name, description, niche, language, audience, status)
          VALUES (${channel.organizationId}, ${channel.channelId}, ${channel.name}, ${channel.description ?? null},
                  ${channel.niche}, ${channel.language}, ${channel.audience ?? null}, ${channel.status})
        `);
      return channel;
    },
    get: async (organizationId: string, channelId: string): Promise<SaasChannel | undefined> => {
      return await this.db.tx(this.ctx(organizationId), async (q) => {
        const rows = await q<ChannelRow[]>`
          SELECT organization_id, channel_id, name, description, niche, language, audience, status, created_at, updated_at
          FROM channels WHERE organization_id = ${organizationId} AND channel_id = ${channelId}`;
        return rows[0] ? channelFromRow(rows[0]) : undefined;
      });
    },
    list: async (organizationId: string): Promise<SaasChannel[]> => {
      return await this.db.tx(this.ctx(organizationId), async (q) => {
        const rows = await q<ChannelRow[]>`
          SELECT organization_id, channel_id, name, description, niche, language, audience, status, created_at, updated_at
          FROM channels WHERE organization_id = ${organizationId} ORDER BY created_at`;
        return rows.map(channelFromRow);
      });
    },
    update: async (organizationId: string, channelId: string, patch: Partial<SaasChannel>): Promise<SaasChannel> => {
      return await this.db.tx(this.ctx(organizationId), async (q) => {
        const existing = await this.channels.get(organizationId, channelId);
        if (!existing) throw new Error(`channel not found: ${channelId}`);
        const merged = { ...existing, ...patch, updatedAt: new Date().toISOString() };
        await q`
          UPDATE channels SET name = ${merged.name}, description = ${merged.description ?? null},
            niche = ${merged.niche}, language = ${merged.language}, audience = ${merged.audience ?? null},
            status = ${merged.status}, updated_at = now()
          WHERE organization_id = ${organizationId} AND channel_id = ${channelId}`;
        return merged;
      });
    },
  };

  // ------------------------------------------------------------- projects
  projects = {
    create: async (project: SaasProject): Promise<SaasProject> => {
      await this.db.tx(this.ctx(project.organizationId), (q) =>
        q`
          INSERT INTO projects (organization_id, project_id, channel_id, name, kind, status)
          VALUES (${project.organizationId}, ${project.projectId}, ${project.channelId || null}, ${project.name}, ${project.kind}, ${project.status})
        `);
      return project;
    },
    get: async (organizationId: string, projectId: string): Promise<SaasProject | undefined> => {
      return await this.db.tx(this.ctx(organizationId), async (q) => {
        const rows = await q<ProjectRow[]>`
          SELECT organization_id, project_id, channel_id, name, kind, status, created_at, updated_at
          FROM projects WHERE organization_id = ${organizationId} AND project_id = ${projectId}`;
        return rows[0] ? projectFromRow(rows[0]) : undefined;
      });
    },
    list: async (organizationId: string, channelId?: string): Promise<SaasProject[]> => {
      return await this.db.tx(this.ctx(organizationId), async (q) => {
        const rows = channelId
          ? await q<ProjectRow[]>`SELECT organization_id, project_id, channel_id, name, kind, status, created_at, updated_at FROM projects WHERE organization_id = ${organizationId} AND channel_id = ${channelId} ORDER BY created_at`
          : await q<ProjectRow[]>`SELECT organization_id, project_id, channel_id, name, kind, status, created_at, updated_at FROM projects WHERE organization_id = ${organizationId} ORDER BY created_at`;
        return rows.map(projectFromRow);
      });
    },
  };

  // ------------------------------------------------------------- production runs
  runs = {
    create: async (input: { productionId: string; organizationId: string; channelId: string; projectId: string; topic: string; workflow: string; tenantOwner: string }): Promise<ProductionRun> => {
      const row: RunRow = {
        organization_id: input.organizationId, production_id: input.productionId, channel_id: input.channelId,
        project_id: input.projectId || null, topic: input.topic, workflow: input.workflow, status: 'DRAFT',
        current_stage: 'draft', requested_at: new Date(), started_at: null, completed_at: null, updated_at: new Date(),
        error_code: null, error_message: null, tenant_owner: input.tenantOwner,
      };
      await this.db.tx(this.ctx(input.organizationId), (q) =>
        q`
          INSERT INTO productions (organization_id, production_id, channel_id, project_id, topic, workflow, status, current_stage, tenant_owner)
          VALUES (${row.organization_id}, ${row.production_id}, ${row.channel_id}, ${row.project_id},
                  ${row.topic}, ${row.workflow}, ${row.status}, ${row.current_stage}, ${row.tenant_owner})
        `);
      return runFromRow(row);
    },
    get: async (organizationId: string, productionId: string): Promise<ProductionRun> => {
      return await this.db.tx(this.ctx(organizationId), async (q) => {
        const rows = await q<RunRow[]>`
          SELECT organization_id, production_id, channel_id, project_id, topic, workflow, status, current_stage,
                 requested_at, started_at, completed_at, updated_at, error_code, error_message, tenant_owner
          FROM productions WHERE organization_id = ${organizationId} AND production_id = ${productionId}`;
        if (!rows[0]) throw new Error(`production not found: ${productionId}`);
        const run = runFromRow(rows[0]);
        // Populate the per-stage progress from the persisted production_stages table.
        const stageRows = await q<Array<Record<string, unknown>>>`
          SELECT stage, status, attempt, started_at, completed_at, error_code, error_message
          FROM production_stages WHERE organization_id = ${organizationId} AND production_id = ${productionId}
          ORDER BY started_at NULLS LAST, stage`;
        run.stages = stageRows.map((r) => ({
          stage: r.stage as string,
          status: r.status as 'PENDING' | 'RUNNING' | 'COMPLETED' | 'FAILED' | 'SKIPPED' | 'CANCELLED',
          startedAt: r.started_at ? (r.started_at as Date).toISOString() : undefined,
          completedAt: r.completed_at ? (r.completed_at as Date).toISOString() : undefined,
          attempts: Number(r.attempt ?? 1),
          error: (r.error_message as string | null) ?? undefined,
          artifacts: [],
          approvalState: 'NOT_REQUIRED',
        }));
        return run;
      });
    },
    list: async (organizationId: string, channelId?: string, projectId?: string): Promise<ProductionRun[]> => {
      return await this.db.tx(this.ctx(organizationId), async (q) => {
        const rows = channelId && projectId
          ? await q<RunRow[]>`SELECT organization_id, production_id, channel_id, project_id, topic, workflow, status, current_stage, requested_at, started_at, completed_at, updated_at, error_code, error_message, tenant_owner FROM productions WHERE organization_id = ${organizationId} AND channel_id = ${channelId} AND project_id = ${projectId} ORDER BY requested_at DESC`
          : channelId
            ? await q<RunRow[]>`SELECT organization_id, production_id, channel_id, project_id, topic, workflow, status, current_stage, requested_at, started_at, completed_at, updated_at, error_code, error_message, tenant_owner FROM productions WHERE organization_id = ${organizationId} AND channel_id = ${channelId} ORDER BY requested_at DESC`
            : projectId
              ? await q<RunRow[]>`SELECT organization_id, production_id, channel_id, project_id, topic, workflow, status, current_stage, requested_at, started_at, completed_at, updated_at, error_code, error_message, tenant_owner FROM productions WHERE organization_id = ${organizationId} AND project_id = ${projectId} ORDER BY requested_at DESC`
              : await q<RunRow[]>`SELECT organization_id, production_id, channel_id, project_id, topic, workflow, status, current_stage, requested_at, started_at, completed_at, updated_at, error_code, error_message, tenant_owner FROM productions WHERE organization_id = ${organizationId} ORDER BY requested_at DESC`;
        return rows.map(runFromRow);
      });
    },
    start: async (organizationId: string, productionId: string): Promise<ProductionRun> => {
      await this.db.tx(this.ctx(organizationId), (q) =>
        q`UPDATE productions SET status = 'RUNNING', current_stage = 'research', started_at = now(), updated_at = now() WHERE organization_id = ${organizationId} AND production_id = ${productionId}`);
      return await this.runs.get(organizationId, productionId);
    },
    pause: async (organizationId: string, productionId: string): Promise<ProductionRun> => {
      await this.db.tx(this.ctx(organizationId), (q) =>
        q`UPDATE productions SET status = 'PAUSED', updated_at = now() WHERE organization_id = ${organizationId} AND production_id = ${productionId}`);
      return await this.runs.get(organizationId, productionId);
    },
    startRevision: async (organizationId: string, productionId: string, stage: 'asset_selection' | 'timeline_planning' = 'timeline_planning'): Promise<ProductionRun> => {
      await this.db.tx(this.ctx(organizationId), (q) =>
        q`UPDATE productions SET status = 'RUNNING', current_stage = ${stage}, error_code = NULL, error_message = NULL, completed_at = NULL, updated_at = now() WHERE organization_id = ${organizationId} AND production_id = ${productionId}`);
      return await this.runs.get(organizationId, productionId);
    },
    resume: async (organizationId: string, productionId: string): Promise<ProductionRun> => {
      await this.db.tx(this.ctx(organizationId), (q) =>
        q`UPDATE productions SET status = 'RUNNING', updated_at = now() WHERE organization_id = ${organizationId} AND production_id = ${productionId}`);
      return await this.runs.get(organizationId, productionId);
    },
    cancel: async (organizationId: string, productionId: string, reason?: string): Promise<ProductionRun> => {
      await this.db.tx(this.ctx(organizationId), (q) =>
        q`UPDATE productions SET status = 'CANCELLED', error_message = ${reason ?? null}, updated_at = now() WHERE organization_id = ${organizationId} AND production_id = ${productionId}`);
      return await this.runs.get(organizationId, productionId);
    },
    retry: async (organizationId: string, productionId: string): Promise<ProductionRun> => {
      await this.db.tx(this.ctx(organizationId), (q) =>
        q`UPDATE productions SET status = 'QUEUED', current_stage = 'research', error_code = NULL, error_message = NULL, updated_at = now() WHERE organization_id = ${organizationId} AND production_id = ${productionId}`);
      return await this.runs.get(organizationId, productionId);
    },
    awaitApproval: async (organizationId: string, productionId: string, stage: string): Promise<ProductionRun> => {
      await this.db.tx(this.ctx(organizationId), (q) =>
        q`UPDATE productions SET status = 'WAITING_APPROVAL', current_stage = ${stage}, updated_at = now() WHERE organization_id = ${organizationId} AND production_id = ${productionId}`);
      return await this.runs.get(organizationId, productionId);
    },
    decideApproval: async (organizationId: string, productionId: string, _decision: 'APPROVED' | 'REJECTED' | 'REVISION_REQUESTED', nextStatus: string): Promise<ProductionRun> => {
      const dbStatus = nextStatus === 'AWAITING_APPROVAL' ? 'WAITING_APPROVAL' : nextStatus;
      await this.db.tx(this.ctx(organizationId), (q) =>
        q`UPDATE productions SET status = ${dbStatus}, current_stage = CASE WHEN ${dbStatus} = 'VIDEO_READY' THEN 'final' ELSE current_stage END, completed_at = CASE WHEN ${dbStatus} = 'VIDEO_READY' THEN now() ELSE completed_at END, updated_at = now() WHERE organization_id = ${organizationId} AND production_id = ${productionId}`);
      return await this.runs.get(organizationId, productionId);
    },
    /** Advance the production's current stage (keeps status RUNNING). */
    advanceStage: async (organizationId: string, productionId: string, stage: string): Promise<ProductionRun> => {
      await this.db.tx(this.ctx(organizationId), (q) =>
        q`UPDATE productions SET status = 'RUNNING', current_stage = ${stage}, updated_at = now() WHERE organization_id = ${organizationId} AND production_id = ${productionId}`);
      return await this.runs.get(organizationId, productionId);
    },
    /** Mark FINAL success (VIDEO_READY) — only called after QA passes. */
    markVideoReady: async (organizationId: string, productionId: string): Promise<ProductionRun> => {
      await this.db.tx(this.ctx(organizationId), (q) =>
        q`UPDATE productions SET status = 'VIDEO_READY', current_stage = 'final', error_code = NULL, error_message = NULL, completed_at = now(), updated_at = now() WHERE organization_id = ${organizationId} AND production_id = ${productionId}`);
      return await this.runs.get(organizationId, productionId);
    },
    /** QA gate failed → production enters REVISION_REQUIRED with the findings. */
    markRevisionRequired: async (organizationId: string, productionId: string, reason: string): Promise<ProductionRun> => {
      await this.db.tx(this.ctx(organizationId), (q) =>
        q`UPDATE productions SET status = 'REVISION_REQUIRED', current_stage = 'quality_review', error_message = ${reason}, updated_at = now() WHERE organization_id = ${organizationId} AND production_id = ${productionId}`);
      return await this.runs.get(organizationId, productionId);
    },
    /** Hard failure → FAILED with the error. */
    markFailed: async (organizationId: string, productionId: string, error: string): Promise<ProductionRun> => {
      await this.db.tx(this.ctx(organizationId), (q) =>
        q`UPDATE productions SET status = 'FAILED', current_stage = 'error', error_message = ${error}, updated_at = now() WHERE organization_id = ${organizationId} AND production_id = ${productionId}`);
      return await this.runs.get(organizationId, productionId);
    },
  };

  // ------------------------------------------------------------- approvals
  approvals = {
    create: async (approval: SaasApproval): Promise<SaasApproval> => {
      await this.db.tx(this.ctx(approval.organizationId), (q) =>
        q`
          INSERT INTO production_events (organization_id, production_id, event, payload)
          VALUES (${approval.organizationId}, ${approval.productionId}, 'approval.created',
                  ${JSON.stringify(approval)})`);
      return approval;
    },
    listPending: async (organizationId: string): Promise<SaasApproval[]> => {
      return await this.db.tx(this.ctx(organizationId), async (q) => {
        const rows = await q<Array<{ event: string; payload: Record<string, unknown>; created_at: Date }>>`
          SELECT event, payload, created_at
          FROM production_events
          WHERE organization_id = ${organizationId} AND event IN ('approval.created', 'approval.decided')
          ORDER BY created_at ASC`;
        const pending = new Map<string, SaasApproval>();
        for (const r of rows) {
          const p = r.payload ?? {};
          const approvalId = typeof p.approvalId === 'string' ? p.approvalId : '';
          if (!approvalId) continue;
          if (r.event === 'approval.created') {
            pending.set(approvalId, {
              schemaVersion: '1.0.0',
              approvalId,
              organizationId,
              productionId: typeof p.productionId === 'string' ? p.productionId : '',
              channelId: typeof p.channelId === 'string' ? p.channelId : '',
              action: (typeof p.action === 'string' ? p.action : 'PRODUCTION_CONTINUE') as SaasApproval['action'],
              reason: typeof p.reason === 'string' ? p.reason : undefined,
              qualityScore: typeof p.qualityScore === 'number' ? p.qualityScore : undefined,
              issues: Array.isArray(p.issues) ? (p.issues as string[]) : [],
              revisionHistory: Array.isArray(p.revisionHistory) ? (p.revisionHistory as string[]) : [],
              status: 'PENDING',
              requestedBy: typeof p.requestedBy === 'string' ? p.requestedBy : 'system',
              createdAt: typeof p.createdAt === 'string' ? p.createdAt : r.created_at.toISOString(),
            });
          } else if (r.event === 'approval.decided') {
            pending.delete(approvalId);
          }
        }
        return [...pending.values()];
      });
    },
    decide: async (organizationId: string, approvalId: string, decision: 'APPROVED' | 'REJECTED' | 'REVISION_REQUESTED', decidedBy: string, decisionReason: string | undefined, previousStatus: string, newStatus: string): Promise<SaasApproval> => {
      // Record the decision as an event; the caller updates the production via runs.decideApproval.
      await this.db.tx(this.ctx(organizationId, decidedBy), (q) =>
        q`
          INSERT INTO production_events (organization_id, production_id, event, payload)
          VALUES (${organizationId}, ${approvalId.split(':')[1] ?? ''}, 'approval.decided',
                  ${JSON.stringify({ approvalId, decision, decidedBy, decisionReason: decisionReason ?? null, previousStatus, newStatus })})`);
      return {
        schemaVersion: '1.0.0',
        approvalId,
        organizationId,
        productionId: approvalId.split(':')[1] ?? '',
        channelId: '',
        action: 'PRODUCTION_CONTINUE',
        reason: undefined,
        issues: [],
        revisionHistory: [],
        status: 'DECIDED',
        requestedBy: decidedBy,
        decision,
        decidedBy,
        decidedAt: new Date().toISOString(),
        decisionReason: decisionReason ?? '',
        previousStatus: previousStatus as SaasApproval['previousStatus'],
        newStatus: newStatus as SaasApproval['newStatus'],
      } as unknown as SaasApproval;
    },
  };

  // ------------------------------------------------------------- credentials
  credentials = {
    create: async (input: { organizationId: string; credentialRef: string; provider: SaasCredential['provider']; label: string; source: SaasCredential['source']; createdBy: string }): Promise<SaasCredential> => {
      const credential: SaasCredential = {
        schemaVersion: '1.0.0',
        credentialRef: input.credentialRef,
        organizationId: input.organizationId,
        provider: input.provider,
        label: input.label,
        source: input.source,
        status: 'CONFIGURED',
        createdAt: new Date().toISOString(),
        createdBy: input.createdBy,
      };
      // Credentials are references only; secret material lives in the credentials package.
      await this.db.tx(this.ctx(input.organizationId, input.createdBy), (q) =>
        q`
          INSERT INTO production_events (organization_id, production_id, event, payload)
          VALUES (${input.organizationId}, 'credential', 'credential.registered',
                  ${JSON.stringify(credential)})
        `);
      return credential;
    },
    list: async (organizationId: string): Promise<SaasCredential[]> => {
      return await this.db.tx(this.ctx(organizationId), async (q) => {
        const rows = await q<Array<{ event: string; payload: Record<string, unknown>; created_at: Date }>>`
          SELECT event, payload, created_at
          FROM production_events
          WHERE organization_id = ${organizationId} AND production_id = 'credential' AND event IN ('credential.registered', 'credential.removed')
          ORDER BY created_at ASC`;
        const active = new Map<string, SaasCredential>();
        for (const r of rows) {
          const p = r.payload ?? {};
          const ref = typeof p.credentialRef === 'string' ? p.credentialRef : '';
          if (!ref) continue;
          if (r.event === 'credential.registered') {
            active.set(ref, {
              schemaVersion: '1.0.0',
              credentialRef: ref,
              organizationId,
              provider: (typeof p.provider === 'string' ? p.provider : 'custom') as SaasCredential['provider'],
              label: typeof p.label === 'string' ? p.label : ref,
              source: (typeof p.source === 'string' ? p.source : 'encrypted') as SaasCredential['source'],
              status: 'CONFIGURED',
              createdAt: typeof p.createdAt === 'string' ? p.createdAt : r.created_at.toISOString(),
              createdBy: typeof p.createdBy === 'string' ? p.createdBy : 'system',
            });
          } else if (r.event === 'credential.removed') {
            active.delete(ref);
          }
        }
        return [...active.values()];
      });
    },
    remove: async (organizationId: string, credentialRef: string): Promise<void> => {
      await this.db.tx(this.ctx(organizationId), (q) =>
        q`
          INSERT INTO production_events (organization_id, production_id, event, payload)
          VALUES (${organizationId}, 'credential', 'credential.removed',
                  ${JSON.stringify({ credentialRef })})
        `);
    },
    status: async (organizationId: string, credentialRef: string): Promise<SaasCredential | undefined> => {
      const all = await this.credentials.list(organizationId);
      return all.find((c) => c.credentialRef === credentialRef);
    },
  };

  // ------------------------------------------------------------- usage
  usage = {
    record: async (event: UsageEvent): Promise<UsageEvent> => {
      await this.db.tx(this.ctx(event.organizationId), (q) =>
        q`
          INSERT INTO usage_events (event_id, organization_id, channel_id, production_id, provider, operation, units, cost_usd, cost_kind, metadata, timestamp)
          VALUES (${event.eventId}, ${event.organizationId}, ${event.channelId ?? null}, ${event.productionId ?? null},
                  ${event.provider}, ${event.operation}, ${event.units ?? 0}, ${event.estimatedCostUsd ?? 0},
                  ${event.costKind ?? 'UNKNOWN'}, ${JSON.stringify(event.metadata ?? {})}, ${event.timestamp ?? new Date().toISOString()})
        `);
      return event;
    },
    list: async (organizationId: string): Promise<UsageEvent[]> => {
      return await this.db.tx(this.ctx(organizationId), async (q) => {
        const rows = await q<Array<{ event_id: string; provider: string; operation: string; units: number; cost_usd: number; cost_kind: string; timestamp: Date }>>`
          SELECT event_id, provider, operation, units, cost_usd, cost_kind, timestamp FROM usage_events WHERE organization_id = ${organizationId} ORDER BY timestamp DESC LIMIT 500`;
        return rows.map((r) => ({
          schemaVersion: '1.0.0',
          eventId: r.event_id,
          organizationId,
          provider: r.provider,
          operation: r.operation,
          units: r.units,
          estimatedCostUsd: r.cost_usd,
          costKind: r.cost_kind as UsageEvent['costKind'],
          timestamp: r.timestamp.toISOString(),
        } as UsageEvent));
      });
    },
    enforce: async (organizationId: string, metric: string, units: number): Promise<void> => {
      await this.db.tx(this.ctx(organizationId), async (q) => {
        const limits = await q<Array<{ limit_units: number; action: string }>>`
          SELECT limit_units, action FROM quota_limits WHERE organization_id = ${organizationId} AND metric = ${metric}`;
        if (limits.length === 0) return; // no limit configured → allow
        const used = await q<Array<{ total: number }>>`
          SELECT COALESCE(SUM(units), 0) AS total FROM usage_events WHERE organization_id = ${organizationId} AND operation = ${metric}`;
        const usedUnits = Number(used[0]?.total ?? 0);
        if (usedUnits + units > Number(limits[0].limit_units) && limits[0].action === 'BLOCK') {
          throw new Error(`QUOTA_EXCEEDED: ${metric} limit ${limits[0].limit_units} (used ${usedUnits}, request ${units})`);
        }
      });
    },
    quota: async (organizationId: string, metric: string): Promise<QuotaUsage> => {
      return await this.db.tx(this.ctx(organizationId), async (q) => {
        const limits = await q<Array<{ limit_units: number; action: string }>>`
          SELECT limit_units, action FROM quota_limits WHERE organization_id = ${organizationId} AND metric = ${metric}`;
        const used = await q<Array<{ total: number }>>`
          SELECT COALESCE(SUM(units), 0) AS total FROM usage_events WHERE organization_id = ${organizationId} AND operation = ${metric}`;
        const usedUnits = Number(used[0]?.total ?? 0);
        const limit = limits[0] ? Number(limits[0].limit_units) : Number.MAX_SAFE_INTEGER;
        return {
          metric: metric as QuotaUsage['metric'],
          used: usedUnits,
          limit,
          action: (limits[0]?.action as QuotaUsage['action']) ?? 'ALLOW_OVERAGE',
          exceeded: usedUnits > limit,
        };
      });
    },
  };

  // ------------------------------------------------------------- audit
  audit = {
    record: async (event: Omit<AuditEvent, 'schemaVersion' | 'eventId' | 'timestamp'>): Promise<AuditEvent> => {
      const full: AuditEvent = {
        schemaVersion: '1.0.0',
        eventId: crypto.randomUUID().replace(/-/g, ''),
        timestamp: new Date().toISOString(),
        ...event,
      };
      // Store the state diffs as JSONB; previousState/newState are the contract
      // fields (secrets are never recorded — the audit payload carries only
      // structural state, never credential material).
      const statePayload = {
        previousState: full.previousState ?? null,
        newState: full.newState ?? null,
        ip: full.ip ?? null,
      };
      await this.db.tx(this.ctx(full.organizationId, full.userId), (q) =>
        q`
          INSERT INTO audit_logs (event_id, organization_id, user_id, action, resource, resource_id, payload, timestamp)
          VALUES (${full.eventId}, ${full.organizationId}, ${full.userId}, ${full.action},
                  ${full.resource}, ${full.resourceId}, ${JSON.stringify(statePayload)}, ${full.timestamp})
        `);
      return full;
    },
    list: async (organizationId: string): Promise<AuditEvent[]> => {
      return await this.db.tx(this.ctx(organizationId), async (q) => {
        const rows = await q<Array<{ event_id: string; user_id: string | null; action: string; resource: string | null; resource_id: string | null; payload: { previousState: unknown; newState: unknown; ip: string | null }; timestamp: Date }>>`
          SELECT event_id, user_id, action, resource, resource_id, payload, timestamp FROM audit_logs WHERE organization_id = ${organizationId} ORDER BY timestamp DESC LIMIT 500`;
        return rows.map((r) => {
          const state = (r.payload ?? {}) as { previousState?: unknown; newState?: unknown; ip?: string | null };
          return {
            schemaVersion: '1.0.0',
            eventId: r.event_id,
            organizationId,
            userId: r.user_id ?? '',
            action: r.action,
            resource: r.resource ?? '',
            resourceId: r.resource_id ?? '',
            previousState: state.previousState as Record<string, unknown> | undefined,
            newState: state.newState as Record<string, unknown> | undefined,
            ip: state.ip ?? undefined,
            timestamp: r.timestamp.toISOString(),
          } as AuditEvent;
        });
      });
    },
  };

  // ------------------------------------------------------------- notifications
  notifications = {
    notify: async (input: { organizationId: string; userId: string; event: SaasNotification['event']; title: string; body?: string; productionId?: string }): Promise<SaasNotification> => {
      const notification: SaasNotification = {
        schemaVersion: '1.0.0',
        notificationId: crypto.randomUUID().replace(/-/g, ''),
        organizationId: input.organizationId,
        userId: input.userId,
        event: input.event,
        title: input.title,
        body: input.body ?? '',
        productionId: input.productionId,
        read: false,
        createdAt: new Date().toISOString(),
      };
      await this.db.tx(this.ctx(input.organizationId, input.userId), (q) =>
        q`
          INSERT INTO notifications (notification_id, organization_id, user_id, event, title, body, production_id, read)
          VALUES (${notification.notificationId}, ${notification.organizationId}, ${notification.userId},
                  ${notification.event}, ${notification.title}, ${notification.body ?? null},
                  ${notification.productionId ?? null}, false)
        `);
      return notification;
    },
    listForUser: async (organizationId: string, userId: string, unreadOnly?: boolean): Promise<SaasNotification[]> => {
      return await this.db.tx(this.ctx(organizationId, userId), async (q) => {
        const rows = unreadOnly
          ? await q<Array<Record<string, unknown> & { notification_id: string }>>`SELECT * FROM notifications WHERE organization_id = ${organizationId} AND user_id = ${userId} AND read = false ORDER BY created_at DESC LIMIT 100`
          : await q<Array<Record<string, unknown> & { notification_id: string }>>`SELECT * FROM notifications WHERE organization_id = ${organizationId} AND user_id = ${userId} ORDER BY created_at DESC LIMIT 100`;
        return rows.map((r) => ({
          schemaVersion: '1.0.0',
          notificationId: r.notification_id,
          organizationId,
          userId,
          event: r.event as SaasNotification['event'],
          title: r.title as string,
          body: (r.body as string | null) ?? '',
          productionId: (r.production_id as string | null) ?? undefined,
          read: r.read as boolean,
          createdAt: (r.created_at as Date).toISOString(),
        } as SaasNotification));
      });
    },
    countUnread: async (organizationId: string, userId: string): Promise<number> => {
      return await this.db.tx(this.ctx(organizationId, userId), async (q) => {
        const rows = await q<Array<{ n: number }>>`SELECT count(*) AS n FROM notifications WHERE organization_id = ${organizationId} AND user_id = ${userId} AND read = false`;
        return Number(rows[0]?.n ?? 0);
      });
    },
  };

  // ------------------------------------------------------------- idempotency
  idempotency = {
    get: async (organizationId: string, key: string): Promise<{ resourceId: string; responseHash?: string } | undefined> => {
      return await this.db.tx(this.ctx(organizationId), async (q) => {
        const rows = await q<Array<{ resource_id: string; response_hash: string | null }>>`
          SELECT resource_id, response_hash FROM idempotency_records WHERE organization_id = ${organizationId} AND idempotency_key = ${key}`;
        return rows[0] ? { resourceId: rows[0].resource_id, responseHash: rows[0].response_hash ?? undefined } : undefined;
      });
    },
    set: async (organizationId: string, key: string, resourceId: string, responseHash?: string): Promise<void> => {
      await this.db.tx(this.ctx(organizationId), (q) =>
        q`
          INSERT INTO idempotency_records (organization_id, idempotency_key, operation, resource_id, response_hash)
          VALUES (${organizationId}, ${key}, 'production', ${resourceId}, ${responseHash ?? null})
          ON CONFLICT (organization_id, idempotency_key) DO UPDATE SET resource_id = EXCLUDED.resource_id
        `);
    },
    /** ControlPlane IdempotencyStore adapter: put(org, key, response). */
    put: async (organizationId: string, key: string, response: unknown): Promise<void> => {
      await this.db.tx(this.ctx(organizationId), (q) =>
        q`
          INSERT INTO idempotency_records (organization_id, idempotency_key, operation, resource_id)
          VALUES (${organizationId}, ${key}, 'generic', ${typeof response === 'string' ? response : JSON.stringify(response ?? {})})
          ON CONFLICT (organization_id, idempotency_key) DO UPDATE SET resource_id = EXCLUDED.resource_id
        `);
    },
  };

  // ------------------------------------------------------------- production stages
  stages = {
    /** Upsert one stage row (status lifecycle persisted; survives restart). */
    upsert: async (input: {
      organizationId: string; productionId: string; stage: string;
      status: 'PENDING' | 'RUNNING' | 'COMPLETED' | 'FAILED' | 'SKIPPED' | 'CANCELLED';
      attempt?: number; startedAt?: string; completedAt?: string; errorCode?: string; errorMessage?: string;
    }): Promise<void> => {
      await this.db.tx(this.ctx(input.organizationId), (q) =>
        q`
          INSERT INTO production_stages (organization_id, production_id, stage, status, attempt, started_at, completed_at, error_code, error_message)
          VALUES (${input.organizationId}, ${input.productionId}, ${input.stage}, ${input.status},
                  ${input.attempt ?? 1}, ${input.startedAt ?? null}, ${input.completedAt ?? null},
                  ${input.errorCode ?? null}, ${input.errorMessage ?? null})
          ON CONFLICT (organization_id, production_id, stage) DO UPDATE SET
            status = EXCLUDED.status,
            attempt = COALESCE(EXCLUDED.attempt, production_stages.attempt),
            started_at = COALESCE(EXCLUDED.started_at, production_stages.started_at),
            completed_at = EXCLUDED.completed_at,
            error_code = EXCLUDED.error_code,
            error_message = EXCLUDED.error_message
        `);
    },
    list: async (organizationId: string, productionId: string): Promise<Array<{
      stage: string; status: string; attempt: number; startedAt: string | null;
      completedAt: string | null; errorCode: string | null; errorMessage: string | null;
    }>> => {
      return await this.db.tx(this.ctx(organizationId), async (q) => {
        const rows = await q<Array<Record<string, unknown>>>`
          SELECT stage, status, attempt, started_at, completed_at, error_code, error_message
          FROM production_stages WHERE organization_id = ${organizationId} AND production_id = ${productionId}
          ORDER BY started_at NULLS LAST, stage`;
        return rows.map((r) => ({
          stage: r.stage as string,
          status: r.status as string,
          attempt: Number(r.attempt ?? 1),
          startedAt: r.started_at ? (r.started_at as Date).toISOString() : null,
          completedAt: r.completed_at ? (r.completed_at as Date).toISOString() : null,
          errorCode: (r.error_code as string | null) ?? null,
          errorMessage: (r.error_message as string | null) ?? null,
        }));
      });
    },
  };

  // ------------------------------------------------------------- production events
  events = {
    /** Append one auditable production event (durable history, drives SSE/WS). */
    record: async (input: { organizationId: string; productionId: string; event: string; stage?: string; payload?: Record<string, unknown> }): Promise<void> => {
      await this.db.tx(this.ctx(input.organizationId), (q) =>
        q`
          INSERT INTO production_events (organization_id, production_id, event, stage, payload)
          VALUES (${input.organizationId}, ${input.productionId}, ${input.event}, ${input.stage ?? null},
                  ${JSON.stringify(input.payload ?? {})})
        `);
    },
    list: async (organizationId: string, productionId: string): Promise<Array<{
      eventId: number; event: string; stage: string | null; payload: Record<string, unknown>; createdAt: string;
    }>> => {
      return await this.db.tx(this.ctx(organizationId), async (q) => {
        const rows = await q<Array<Record<string, unknown>>>`
          SELECT event_id, event, stage, payload, created_at
          FROM production_events WHERE organization_id = ${organizationId} AND production_id = ${productionId}
          ORDER BY event_id`;
        return rows.map((r) => ({
          eventId: Number(r.event_id),
          event: r.event as string,
          stage: (r.stage as string | null) ?? null,
          payload: (r.payload ?? {}) as Record<string, unknown>,
          createdAt: (r.created_at as Date).toISOString(),
        }));
      });
    },
  };
}

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

