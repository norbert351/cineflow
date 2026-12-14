import { describe, expect, it } from 'vitest';
import {
  apiErrorSchema, approvalDecisionSchema, auditEventSchema, dashboardSummarySchema,
  membershipSchema, productionRunSchema, productionStatusSchema, quotaLimitSchema,
  saasApprovalSchema, saasChannelSchema, saasCredentialSchema, saasNotificationSchema,
  saasOrganizationSchema, saasProjectSchema, saasSessionSchema, saasUserSchema,
  usageEventSchema, PRODUCTION_TRANSITIONS, PRODUCTION_TERMINAL,
} from './saas-platform.js';

const iso = '2026-08-01T10:00:00Z';

function user() {
  return { schemaVersion: '1.0.0', userId: 'u1', email: 'a@example.com', displayName: 'A', accountStatus: 'ACTIVE', createdAt: iso };
}
function organization() {
  return { schemaVersion: '1.0.0', organizationId: 'org1', name: 'Org One', ownerUserId: 'u1', createdAt: iso, status: 'ACTIVE' };
}
function channel() {
  return { schemaVersion: '1.0.0', channelId: 'c1', organizationId: 'org1', name: 'Deep Currents', niche: 'documentary', language: 'en', status: 'ACTIVE', createdAt: iso, updatedAt: iso };
}
function project() {
  return { schemaVersion: '1.0.0', projectId: 'p1', organizationId: 'org1', channelId: 'c1', name: 'Series', kind: 'SERIES', status: 'ACTIVE', createdAt: iso, updatedAt: iso };
}
function run() {
  return {
    schemaVersion: '1.0.0', productionId: 'pr1', organizationId: 'org1', channelId: 'c1',
    projectId: 'p1', topic: 'bioluminescence', workflow: 'default', status: 'DRAFT',
    currentStage: 'research', createdAt: iso, updatedAt: iso, revision: 0,
    qualityStatus: 'UNKNOWN', publicationStatus: 'UNPUBLISHED', stages: [], tenantOwner: 'org1',
  };
}

describe('saas contracts', () => {
  it('validates users, organizations, memberships and sessions', () => {
    expect(saasUserSchema.parse(user()).userId).toBe('u1');
    expect(saasOrganizationSchema.parse(organization()).ownerUserId).toBe('u1');
    expect(membershipSchema.parse({ schemaVersion: '1.0.0', organizationId: 'org1', userId: 'u1', role: 'ADMIN', joinedAt: iso }).role).toBe('ADMIN');
    expect(saasSessionSchema.parse({ schemaVersion: '1.0.0', sessionId: 's1', userId: 'u1', issuedAt: iso, expiresAt: iso }).revoked).toBe(false);
    expect(() => membershipSchema.parse({ schemaVersion: '1.0.0', organizationId: 'org1', userId: 'u1', role: 'SUPERUSER', joinedAt: iso })).toThrow();
  });

  it('requires explicit tenant ownership on channels, projects and runs', () => {
    expect(saasChannelSchema.parse(channel()).organizationId).toBe('org1');
    expect(saasProjectSchema.parse(project()).channelId).toBe('c1');
    const parsed = productionRunSchema.parse(run());
    expect(parsed.tenantOwner).toBe('org1');
    expect(() => productionRunSchema.parse({ ...run(), tenantOwner: undefined })).toThrow();
  });

  it('supports all 15 production statuses and legal transitions', () => {
    const statuses = productionStatusSchema.options;
    expect(statuses).toHaveLength(15);
    expect(statuses).toContain('VIDEO_READY');
    expect(PRODUCTION_TRANSITIONS.DRAFT).toContain('QUEUED');
    expect(PRODUCTION_TRANSITIONS.QUEUED).toContain('RUNNING');
    expect(PRODUCTION_TRANSITIONS.READY_TO_PUBLISH).toContain('PUBLISHING');
    expect(PRODUCTION_TRANSITIONS.PUBLISHING).toContain('PUBLISHED');
    expect(PRODUCTION_TRANSITIONS.PUBLISHED).toEqual([]);
    expect(PRODUCTION_TRANSITIONS.VIDEO_READY).toEqual([]);
    expect(PRODUCTION_TERMINAL).toEqual(['PUBLISHED', 'VIDEO_READY', 'CANCELLED']);
    expect(PRODUCTION_TRANSITIONS.FAILED).toContain('QUEUED');
  });

  it('records approvals with decision trail', () => {
    const approval = saasApprovalSchema.parse({
      schemaVersion: '1.0.0', approvalId: 'ap1', organizationId: 'org1', productionId: 'pr1',
      channelId: 'c1', action: 'PRODUCTION_CONTINUE', status: 'DECIDED', requestedBy: 'u1', createdAt: iso,
      decision: 'APPROVED', decidedBy: 'u2', decidedAt: iso, previousStatus: 'READY_TO_PUBLISH', newStatus: 'PUBLISHING',
    });
    expect(approval.decision).toBe('APPROVED');
    expect(approvalDecisionSchema.options).toEqual(['APPROVED', 'REJECTED', 'REVISION_REQUESTED']);
  });

  it('credential references never carry values', () => {
    const credential = saasCredentialSchema.parse({
      schemaVersion: '1.0.0', credentialRef: 'cred:org1:youtube', organizationId: 'org1',
      provider: 'youtube', label: 'Main', source: 'environment', createdAt: iso, createdBy: 'u1', status: 'CONFIGURED',
    });
    expect(credential.credentialRef).toMatch(/^cred:/);
    expect(Object.keys(credential)).not.toContain('apiKey');
    expect(JSON.stringify(credential)).not.toContain('secret');
  });

  it('usage events are immutable records with explicit cost kind', () => {
    const event = usageEventSchema.parse({
      schemaVersion: '1.0.0', eventId: 'ue1', organizationId: 'org1', channelId: 'c1',
      productionId: 'pr1', provider: 'openai', operation: 'AI_CALL', units: 3,
      costKind: 'ESTIMATED', estimatedCostUsd: 0.15, timestamp: iso,
    });
    expect(event.costKind).toBe('ESTIMATED');
    expect(event.estimatedCostUsd).toBe(0.15);
  });

  it('quotas support BLOCK, WARN and ALLOW_OVERAGE', () => {
    const quota = quotaLimitSchema.parse({
      schemaVersion: '1.0.0', organizationId: 'org1', metric: 'AI_CALLS', limit: 100, action: 'WARN', period: 'MONTHLY',
    });
    expect(quota.action).toBe('WARN');
  });

  it('audit events record before/after state', () => {
    const event = auditEventSchema.parse({
      schemaVersion: '1.0.0', eventId: 'ae1', organizationId: 'org1', userId: 'u1',
      action: 'PRODUCTION_STARTED', resource: 'production', resourceId: 'pr1',
      previousState: { status: 'DRAFT' }, newState: { status: 'QUEUED' }, timestamp: iso,
    });
    expect(event.action).toBe('PRODUCTION_STARTED');
  });

  it('notifications carry typed events and provider-agnostic shape', () => {
    const notification = saasNotificationSchema.parse({
      schemaVersion: '1.0.0', notificationId: 'n1', organizationId: 'org1', userId: 'u1',
      event: 'APPROVAL_REQUIRED', title: 'Approval needed', productionId: 'pr1', createdAt: iso,
    });
    expect(notification.event).toBe('APPROVAL_REQUIRED');
  });

  it('api errors carry code, request id and retryable flag, never internals', () => {
    const error = apiErrorSchema.parse({ code: 'TENANT_FORBIDDEN', message: 'no access', requestId: 'req-1', retryable: false });
    expect(error.code).toBe('TENANT_FORBIDDEN');
    expect(JSON.stringify(error)).not.toMatch(/password|token|\/tmp|credential/i);
  });

  it('dashboard summaries expose aggregated numbers only', () => {
    const summary = dashboardSummarySchema.parse({
      organizationId: 'org1', channels: 2, activeProductions: 3, pendingApprovals: 1,
      recentPublications: 5, passingQuality: 4, publishingStatus: { PUBLISHED: 5 },
      usageThisMonth: { AI_CALLS: 42 }, unreadNotifications: 2,
    });
    expect(summary.activeProductions).toBe(3);
  });
});
