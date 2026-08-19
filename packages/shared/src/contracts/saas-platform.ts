import { z } from 'zod';

/**
 * SaaS control plane contracts (Phase 15). Tenant-owned resources, RBAC,
 * production runs, approvals, credential references, usage, quotas, audit
 * and notifications. Tenant ownership is explicit on every resource and
 * never inferred from client input alone.
 */

export const userIdSchema = z.string().min(1).max(64);
export const organizationIdSchema = z.string().min(1).max(64);
export const channelIdSchema = z.string().min(1).max(64);
export const projectIdSchema = z.string().min(1).max(64);
export const productionIdSchema = z.string().min(1).max(64);
export const approvalIdSchema = z.string().min(1).max(64);
export const credentialRefSchema = z.string().regex(/^cred:[a-z0-9-]+:[a-z0-9-]+$/i);
export const usageEventIdSchema = z.string().min(1).max(64);
export const auditEventIdSchema = z.string().min(1).max(64);
export const notificationIdSchema = z.string().min(1).max(64);

export const accountStatusSchema = z.enum(['ACTIVE', 'DISABLED', 'PENDING']);
export const membershipRoleSchema = z.enum(['OWNER', 'ADMIN', 'EDITOR', 'VIEWER']);

export const saasUserSchema = z
  .object({
    schemaVersion: z.string().regex(/^\d+\.\d+\.\d+$/),
    userId: userIdSchema,
    email: z.string().email(),
    displayName: z.string().min(1).max(120),
    accountStatus: accountStatusSchema,
    createdAt: z.string().datetime({ offset: true }),
    lastLoginAt: z.string().datetime({ offset: true }).optional(),
  })
  .strict();

export const saasOrganizationSchema = z
  .object({
    schemaVersion: z.string().regex(/^\d+\.\d+\.\d+$/),
    organizationId: organizationIdSchema,
    name: z.string().min(1).max(160),
    ownerUserId: userIdSchema,
    createdAt: z.string().datetime({ offset: true }),
    status: z.enum(['ACTIVE', 'SUSPENDED']),
  })
  .strict();

export const membershipSchema = z
  .object({
    schemaVersion: z.string().regex(/^\d+\.\d+\.\d+$/),
    organizationId: organizationIdSchema,
    userId: userIdSchema,
    role: membershipRoleSchema,
    joinedAt: z.string().datetime({ offset: true }),
  })
  .strict();

export const saasSessionSchema = z
  .object({
    schemaVersion: z.string().regex(/^\d+\.\d+\.\d+$/),
    sessionId: z.string().min(1),
    userId: userIdSchema,
    issuedAt: z.string().datetime({ offset: true }),
    expiresAt: z.string().datetime({ offset: true }),
    revoked: z.boolean().default(false),
  })
  .strict();

export const saasChannelSchema = z
  .object({
    schemaVersion: z.string().regex(/^\d+\.\d+\.\d+$/),
    channelId: channelIdSchema,
    organizationId: organizationIdSchema,
    name: z.string().min(1).max(160),
    description: z.string().max(2000).optional(),
    niche: z.string().min(1).max(120),
    language: z.string().min(2).max(16),
    audience: z.string().max(400).optional(),
    brandConfigRef: z.string().min(1).optional(),
    productionConfigRef: z.string().min(1).optional(),
    publishingPolicyRef: z.string().min(1).optional(),
    learningProfileId: z.string().min(1).optional(),
    status: z.enum(['ACTIVE', 'PAUSED', 'ARCHIVED']),
    createdAt: z.string().datetime({ offset: true }),
    updatedAt: z.string().datetime({ offset: true }),
  })
  .strict();

export const saasProjectSchema = z
  .object({
    schemaVersion: z.string().regex(/^\d+\.\d+\.\d+$/),
    projectId: projectIdSchema,
    organizationId: organizationIdSchema,
    channelId: channelIdSchema,
    name: z.string().min(1).max(160),
    kind: z.enum(['SERIES', 'CAMPAIGN', 'BATCH', 'ONE_OFF']),
    status: z.enum(['ACTIVE', 'ARCHIVED']),
    createdAt: z.string().datetime({ offset: true }),
    updatedAt: z.string().datetime({ offset: true }),
  })
  .strict();

export const productionStatusSchema = z.enum([
  'DRAFT', 'QUEUED', 'RUNNING', 'PAUSED', 'AWAITING_APPROVAL', 'REVISION_REQUIRED',
  'APPROVED', 'RENDERING', 'QUALITY_CHECK', 'READY_TO_PUBLISH', 'PUBLISHING',
  'PUBLISHED', 'VIDEO_READY', 'FAILED', 'CANCELLED',
]);

export const productionStageSchema = z
  .object({
    stage: z.string().min(1),
    status: z.enum(['PENDING', 'RUNNING', 'COMPLETED', 'FAILED', 'SKIPPED', 'BLOCKED', 'CANCELLED']),
    startedAt: z.string().datetime({ offset: true }).optional(),
    completedAt: z.string().datetime({ offset: true }).optional(),
    attempts: z.number().int().min(0),
    error: z.string().max(2000).optional(),
    artifacts: z.array(z.string()).default([]),
    approvalState: z.enum(['NOT_REQUIRED', 'PENDING', 'APPROVED', 'REJECTED', 'REVISION_REQUESTED']).default('NOT_REQUIRED'),
    durationMs: z.number().int().min(0).optional(),
  })
  .strict();

export const productionRunSchema = z
  .object({
    schemaVersion: z.string().regex(/^\d+\.\d+\.\d+$/),
    productionId: productionIdSchema,
    organizationId: organizationIdSchema,
    channelId: channelIdSchema,
    projectId: projectIdSchema,
    topic: z.string().min(1).max(400),
    workflow: z.string().min(1),
    status: productionStatusSchema,
    currentStage: z.string().min(1),
    createdAt: z.string().datetime({ offset: true }),
    updatedAt: z.string().datetime({ offset: true }),
    startedAt: z.string().datetime({ offset: true }).optional(),
    completedAt: z.string().datetime({ offset: true }).optional(),
    revision: z.number().int().min(0),
    qualityStatus: z.enum(['UNKNOWN', 'PASSING', 'FAILING', 'REVISION_REQUIRED']).default('UNKNOWN'),
    publicationStatus: z.enum(['UNPUBLISHED', 'READY', 'PUBLISHING', 'PUBLISHED', 'FAILED']).default('UNPUBLISHED'),
    error: z.string().max(2000).optional(),
    stages: z.array(productionStageSchema).default([]),
    tenantOwner: z.string().min(1),
  })
  .strict();

export const approvalActionSchema = z.enum(['PUBLISH', 'PRODUCTION_START', 'PRODUCTION_CONTINUE', 'PRODUCTION_REVISION', 'CREDENTIAL_USE']);
export const approvalDecisionSchema = z.enum(['APPROVED', 'REJECTED', 'REVISION_REQUESTED']);

export const saasApprovalSchema = z
  .object({
    schemaVersion: z.string().regex(/^\d+\.\d+\.\d+$/),
    approvalId: approvalIdSchema,
    organizationId: organizationIdSchema,
    productionId: productionIdSchema,
    channelId: channelIdSchema,
    action: approvalActionSchema,
    reason: z.string().max(2000).optional(),
    qualityScore: z.number().min(0).max(100).optional(),
    issues: z.array(z.string()).default([]),
    revisionHistory: z.array(z.string()).default([]),
    status: z.enum(['PENDING', 'DECIDED', 'EXPIRED']),
    requestedBy: userIdSchema,
    createdAt: z.string().datetime({ offset: true }),
    decision: approvalDecisionSchema.optional(),
    decidedBy: userIdSchema.optional(),
    decidedAt: z.string().datetime({ offset: true }).optional(),
    previousStatus: productionStatusSchema.optional(),
    newStatus: productionStatusSchema.optional(),
    decisionReason: z.string().max(2000).optional(),
  })
  .strict();

export const saasCredentialSchema = z
  .object({
    schemaVersion: z.string().regex(/^\d+\.\d+\.\d+$/),
    credentialRef: credentialRefSchema,
    organizationId: organizationIdSchema,
    provider: z.enum(['youtube', 'search', 'assets', 'ai', 'storage', 'analytics', 'custom']),
    label: z.string().min(1).max(120),
    source: z.enum(['environment', 'encrypted', 'secret-manager', 'byok']),
    createdAt: z.string().datetime({ offset: true }),
    createdBy: userIdSchema,
    lastUsedAt: z.string().datetime({ offset: true }).optional(),
    status: z.enum(['CONFIGURED', 'MISSING', 'ROTATED']),
  })
  .strict();

export const costKindSchema = z.enum(['ESTIMATED', 'ACTUAL', 'UNKNOWN']);
export const usageEventSchema = z
  .object({
    schemaVersion: z.string().regex(/^\d+\.\d+\.\d+$/),
    eventId: usageEventIdSchema,
    organizationId: organizationIdSchema,
    channelId: channelIdSchema.optional(),
    productionId: productionIdSchema.optional(),
    provider: z.string().min(1),
    operation: z.string().min(1),
    units: z.number().min(0),
    costKind: costKindSchema,
    estimatedCostUsd: z.number().min(0).optional(),
    timestamp: z.string().datetime({ offset: true }),
    metadata: z.record(z.string(), z.unknown()).default({}),
  })
  .strict();

export const quotaActionSchema = z.enum(['BLOCK', 'WARN', 'ALLOW_OVERAGE']);
export const quotaLimitSchema = z
  .object({
    schemaVersion: z.string().regex(/^\d+\.\d+\.\d+$/),
    organizationId: organizationIdSchema,
    metric: z.enum(['PRODUCTIONS', 'RENDERED_MINUTES', 'AI_CALLS', 'STORAGE_GB', 'CHANNELS', 'MEMBERS', 'ANALYTICS_REQUESTS']),
    limit: z.number().min(0),
    action: quotaActionSchema,
    period: z.enum(['MONTHLY', 'LIFETIME']),
  })
  .strict();

export const quotaUsageSchema = z
  .object({
    metric: z.enum(['PRODUCTIONS', 'RENDERED_MINUTES', 'AI_CALLS', 'STORAGE_GB', 'CHANNELS', 'MEMBERS', 'ANALYTICS_REQUESTS']),
    used: z.number().min(0),
    limit: z.number().min(0),
    action: quotaActionSchema,
    exceeded: z.boolean(),
  })
  .strict();

export const auditEventSchema = z
  .object({
    schemaVersion: z.string().regex(/^\d+\.\d+\.\d+$/),
    eventId: auditEventIdSchema,
    organizationId: organizationIdSchema,
    userId: userIdSchema,
    action: z.string().min(1),
    resource: z.string().min(1),
    resourceId: z.string().min(1),
    previousState: z.record(z.string(), z.unknown()).optional(),
    newState: z.record(z.string(), z.unknown()).optional(),
    timestamp: z.string().datetime({ offset: true }),
    ip: z.string().optional(),
  })
  .strict();

export const notificationEventSchema = z.enum([
  'PRODUCTION_COMPLETED', 'APPROVAL_REQUIRED', 'REVISION_REQUIRED',
  'PUBLISHING_SUCCEEDED', 'PUBLISHING_FAILED', 'ANALYTICS_UPDATED',
  'QUOTA_WARNING', 'PRODUCTION_FAILED',
]);

export const saasNotificationSchema = z
  .object({
    schemaVersion: z.string().regex(/^\d+\.\d+\.\d+$/),
    notificationId: notificationIdSchema,
    organizationId: organizationIdSchema,
    userId: userIdSchema,
    event: notificationEventSchema,
    title: z.string().min(1).max(200),
    body: z.string().max(2000).optional(),
    productionId: productionIdSchema.optional(),
    read: z.boolean().default(false),
    createdAt: z.string().datetime({ offset: true }),
  })
  .strict();

export const apiErrorSchema = z
  .object({
    code: z.string().min(1),
    message: z.string().min(1),
    requestId: z.string().min(1),
    retryable: z.boolean(),
    fieldErrors: z.record(z.string(), z.string()).optional(),
  })
  .strict();

export const apiResponseSchema = <T extends z.ZodType>(schema: T) =>
  z.object({
    data: schema,
    requestId: z.string(),
  });

export const dashboardSummarySchema = z
  .object({
    organizationId: organizationIdSchema,
    channels: z.number().int().min(0),
    activeProductions: z.number().int().min(0),
    pendingApprovals: z.number().int().min(0),
    recentPublications: z.number().int().min(0),
    passingQuality: z.number().int().min(0),
    publishingStatus: z.record(z.string(), z.number().int().min(0)),
    usageThisMonth: z.record(z.string(), z.number().min(0)),
    unreadNotifications: z.number().int().min(0),
  })
  .strict();

export const productionDetailSchema = z
  .object({
    run: productionRunSchema,
    timeline: z.array(
      z.object({
        stage: z.string().min(1),
        status: productionStageSchema.shape.status,
        durationMs: z.number().int().min(0).optional(),
        attempts: z.number().int().min(0),
        errors: z.array(z.string()).default([]),
        artifacts: z.array(z.string()).default([]),
        approvalState: productionStageSchema.shape.approvalState,
      }),
    ),
  })
  .strict();

export type SaasUserId = z.infer<typeof userIdSchema>;
export type OrganizationId = z.infer<typeof organizationIdSchema>;
export type ChannelId = z.infer<typeof channelIdSchema>;
export type ProjectId = z.infer<typeof projectIdSchema>;
export type ProductionId = z.infer<typeof productionIdSchema>;
export type MembershipRole = z.infer<typeof membershipRoleSchema>;
export type AccountStatus = z.infer<typeof accountStatusSchema>;
export type SaasUser = z.infer<typeof saasUserSchema>;
export type SaasOrganization = z.infer<typeof saasOrganizationSchema>;
export type Membership = z.infer<typeof membershipSchema>;
export type SaasSession = z.infer<typeof saasSessionSchema>;
export type SaasChannel = z.infer<typeof saasChannelSchema>;
export type SaasProject = z.infer<typeof saasProjectSchema>;
export type ProductionStatus = z.infer<typeof productionStatusSchema>;
export type ProductionStage = z.infer<typeof productionStageSchema>;
export type ProductionRun = z.infer<typeof productionRunSchema>;
export type ApprovalAction = z.infer<typeof approvalActionSchema>;
export type ApprovalDecision = z.infer<typeof approvalDecisionSchema>;
export type SaasApproval = z.infer<typeof saasApprovalSchema>;
export type SaasCredential = z.infer<typeof saasCredentialSchema>;
export type CostKind = z.infer<typeof costKindSchema>;
export type UsageEvent = z.infer<typeof usageEventSchema>;
export type QuotaAction = z.infer<typeof quotaActionSchema>;
export type QuotaLimit = z.infer<typeof quotaLimitSchema>;
export type QuotaUsage = z.infer<typeof quotaUsageSchema>;
export type AuditEvent = z.infer<typeof auditEventSchema>;
export type NotificationEvent = z.infer<typeof notificationEventSchema>;
export type SaasNotification = z.infer<typeof saasNotificationSchema>;
export type ApiError = z.infer<typeof apiErrorSchema>;
export type DashboardSummary = z.infer<typeof dashboardSummarySchema>;
export type ProductionDetail = z.infer<typeof productionDetailSchema>;

/** Legal production status transitions (the state machine). */
export const PRODUCTION_TRANSITIONS: Record<ProductionStatus, ProductionStatus[]> = {
  DRAFT: ['QUEUED', 'CANCELLED'],
  QUEUED: ['RUNNING', 'CANCELLED', 'PAUSED'],
  RUNNING: ['PAUSED', 'AWAITING_APPROVAL', 'APPROVED', 'REVISION_REQUIRED', 'RENDERING', 'FAILED', 'CANCELLED'],
  PAUSED: ['RUNNING', 'CANCELLED'],
  AWAITING_APPROVAL: ['APPROVED', 'REVISION_REQUIRED', 'CANCELLED'],
  REVISION_REQUIRED: ['DRAFT', 'CANCELLED'],
  APPROVED: ['RENDERING', 'CANCELLED'],
  RENDERING: ['QUALITY_CHECK', 'FAILED', 'CANCELLED'],
  QUALITY_CHECK: ['READY_TO_PUBLISH', 'REVISION_REQUIRED', 'FAILED', 'CANCELLED'],
  READY_TO_PUBLISH: ['PUBLISHING', 'CANCELLED'],
  PUBLISHING: ['PUBLISHED', 'FAILED'],
  PUBLISHED: [],
  VIDEO_READY: [],
  FAILED: ['QUEUED', 'CANCELLED'],
  CANCELLED: [],
};

/** Terminal states: a run in one of these never leaves. */
export const PRODUCTION_TERMINAL: readonly ProductionStatus[] = ['PUBLISHED', 'VIDEO_READY', 'CANCELLED'];
