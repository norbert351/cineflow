/**
 * SaaS schema manifest (Phase 15). The repository's storage layer is a
 * key-value blob abstraction (packages/storage); the control plane keeps
 * its records in tenant-scoped in-memory stores behind narrow interfaces
 * (SaasStore), so no SQL migration is required today. This manifest is the
 * migration contract for a future persistent backend: it documents every
 * record kind, its tenant keys and the required indexes. Any persistent
 * implementation MUST create these indexes before Phase 16.
 */

export const SAAS_SCHEMA_VERSION = 1;

export interface IndexSpec {
  /** Composite keys that must be indexed. */
  unique?: string[][];
  /** Non-unique index columns. */
  indexes: string[][];
}

export const SAAS_INDEXES: Record<string, IndexSpec> = {
  'saas.users': {
    unique: [['userId'], ['email']],
    indexes: [['accountStatus'], ['createdAt']],
  },
  'saas.sessions': {
    unique: [['sessionId'], ['tokenHash']],
    indexes: [['userId'], ['expiresAt']],
  },
  'saas.organizations': {
    unique: [['organizationId']],
    indexes: [['ownerUserId'], ['createdAt']],
  },
  'saas.memberships': {
    unique: [['organizationId', 'userId']],
    indexes: [['organizationId'], ['userId'], ['role']],
  },
  'saas.channels': {
    unique: [['organizationId', 'channelId']],
    indexes: [['organizationId'], ['niche'], ['status'], ['createdAt']],
  },
  'saas.projects': {
    unique: [['organizationId', 'projectId']],
    indexes: [['organizationId'], ['channelId'], ['status'], ['createdAt']],
  },
  'saas.production_runs': {
    unique: [['organizationId', 'productionId']],
    indexes: [['organizationId'], ['channelId'], ['projectId'], ['status'], ['createdAt'], ['updatedAt']],
  },
  'saas.approvals': {
    unique: [['organizationId', 'approvalId']],
    indexes: [['organizationId'], ['productionId'], ['status'], ['createdAt']],
  },
  'saas.credentials': {
    unique: [['organizationId', 'credentialRef']],
    indexes: [['organizationId'], ['provider'], ['status']],
  },
  'saas.usage_events': {
    unique: [['eventId']],
    indexes: [['organizationId'], ['channelId'], ['productionId'], ['provider'], ['operation'], ['timestamp']],
  },
  'saas.audit_events': {
    unique: [['eventId']],
    indexes: [['organizationId'], ['resource', 'resourceId'], ['userId'], ['action'], ['timestamp']],
  },
  'saas.notifications': {
    unique: [['notificationId']],
    indexes: [['organizationId', 'userId'], ['event'], ['read'], ['createdAt']],
  },
  'saas.idempotency': {
    unique: [['organizationId', 'idempotencyKey']],
    indexes: [['organizationId'], ['createdAt']],
  },
};

export interface Migration {
  version: number;
  name: string;
  up: string;
}

/**
 * The full migration history. Version 1 is the initial SaaS schema; later
 * phases append new migrations rather than editing earlier ones.
 */
export const SAAS_MIGRATIONS: Migration[] = [
  {
    version: 1,
    name: 'initial-saas-schema',
    up: 'create all saas.* record kinds with the indexes in SAAS_INDEXES',
  },
];

export function requiredIndexes(recordKind: keyof typeof SAAS_INDEXES): string[][] {
  return SAAS_INDEXES[recordKind]!.indexes;
}
