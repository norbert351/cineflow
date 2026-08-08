import type { Membership, MembershipRole, SaasOrganization } from '@cineflow/shared';
import { membershipSchema, saasOrganizationSchema } from '@cineflow/shared';

/**
 * Organizations and RBAC (Phase 15). Centralized permission model: roles
 * map to actions in one table, never scattered checks. Every org query
 * carries an explicit organizationId.
 */

export type PermissionAction =
  | 'org.settings'
  | 'org.billing'
  | 'org.members.manage'
  | 'org.credentials.manage'
  | 'channel.create'
  | 'channel.manage'
  | 'production.create'
  | 'production.edit'
  | 'production.review'
  | 'production.start'
  | 'production.pause'
  | 'production.cancel'
  | 'production.approve'
  | 'production.publish'
  | 'analytics.view'
  | 'usage.view'
  | 'audit.view'
  | 'notifications.view';

const ROLE_PERMISSIONS: Record<MembershipRole, readonly PermissionAction[]> = {
  OWNER: [
    'org.settings', 'org.billing', 'org.members.manage', 'org.credentials.manage',
    'channel.create', 'channel.manage', 'production.create', 'production.edit',
    'production.review', 'production.start', 'production.pause', 'production.cancel',
    'production.approve', 'production.publish', 'analytics.view', 'usage.view',
    'audit.view', 'notifications.view',
  ],
  ADMIN: [
    'channel.create', 'channel.manage', 'production.create', 'production.edit',
    'production.review', 'production.start', 'production.pause', 'production.cancel',
    'production.approve', 'production.publish', 'analytics.view', 'usage.view',
    'audit.view', 'notifications.view',
  ],
  EDITOR: [
    'production.create', 'production.edit', 'production.review',
    'production.start', 'production.pause', 'production.cancel',
    'analytics.view', 'notifications.view',
  ],
  VIEWER: ['analytics.view', 'audit.view', 'notifications.view'],
};

export interface OrganizationStore {
  create(organization: SaasOrganization): Promise<SaasOrganization>;
  get(organizationId: string): Promise<SaasOrganization | undefined>;
  setStatus(organizationId: string, status: 'ACTIVE' | 'SUSPENDED'): Promise<SaasOrganization>;
}

export class InMemoryOrganizationStore implements OrganizationStore {
  private readonly organizations = new Map<string, SaasOrganization>();

  async create(organization: SaasOrganization): Promise<SaasOrganization> {
    if (this.organizations.has(organization.organizationId)) {
      throw new Error(`organization already exists: ${organization.organizationId}`);
    }
    const parsed = saasOrganizationSchema.parse(organization);
    this.organizations.set(parsed.organizationId, structuredClone(parsed));
    return structuredClone(parsed);
  }

  async get(organizationId: string): Promise<SaasOrganization | undefined> {
    const organization = this.organizations.get(organizationId);
    return organization ? structuredClone(organization) : undefined;
  }

  async setStatus(organizationId: string, status: 'ACTIVE' | 'SUSPENDED'): Promise<SaasOrganization> {
    const existing = this.organizations.get(organizationId);
    if (!existing) throw new Error(`unknown organization ${organizationId}`);
    const updated = saasOrganizationSchema.parse({ ...existing, status });
    this.organizations.set(organizationId, updated);
    return structuredClone(updated);
  }
}

export interface MembershipStore {
  add(membership: Membership): Promise<Membership>;
  get(organizationId: string, userId: string): Promise<Membership | undefined>;
  list(organizationId: string): Promise<Membership[]>;
  remove(organizationId: string, userId: string): Promise<void>;
  setRole(organizationId: string, userId: string, role: MembershipRole): Promise<Membership>;
}

export class InMemoryMembershipStore implements MembershipStore {
  private readonly memberships = new Map<string, Membership>();

  private key(organizationId: string, userId: string): string {
    return `${organizationId}:${userId}`;
  }

  async add(membership: Membership): Promise<Membership> {
    const parsed = membershipSchema.parse(membership);
    this.memberships.set(this.key(parsed.organizationId, parsed.userId), structuredClone(parsed));
    return structuredClone(parsed);
  }

  async get(organizationId: string, userId: string): Promise<Membership | undefined> {
    const membership = this.memberships.get(this.key(organizationId, userId));
    return membership ? structuredClone(membership) : undefined;
  }

  async list(organizationId: string): Promise<Membership[]> {
    return [...this.memberships.values()].filter((membership) => membership.organizationId === organizationId).map((membership) => structuredClone(membership));
  }

  async remove(organizationId: string, userId: string): Promise<void> {
    this.memberships.delete(this.key(organizationId, userId));
  }

  async setRole(organizationId: string, userId: string, role: MembershipRole): Promise<Membership> {
    const existing = this.memberships.get(this.key(organizationId, userId));
    if (!existing) throw new Error(`user ${userId} is not a member of ${organizationId}`);
    const updated = membershipSchema.parse({ ...existing, role });
    this.memberships.set(this.key(organizationId, userId), updated);
    return structuredClone(updated);
  }
}

/** Centralized permission model: the only place roles map to actions. */
export class PermissionModel {
  constructor(private readonly rolePermissions: Record<MembershipRole, readonly PermissionAction[]> = ROLE_PERMISSIONS) {}

  can(role: MembershipRole | undefined, action: PermissionAction): boolean {
    if (!role) return false;
    return this.rolePermissions[role]?.includes(action) ?? false;
  }

  /** Highest role for a user inside an organization, or undefined. */
  async roleFor(store: MembershipStore, organizationId: string, userId: string): Promise<MembershipRole | undefined> {
    const membership = await store.get(organizationId, userId);
    return membership?.role;
  }
}

export interface OrganizationContext {
  organizationId: string;
  userId: string;
  role: MembershipRole;
}

/** Resolve a caller's role inside an org; undefined means not a member. */
export async function resolveContext(
  store: MembershipStore,
  organizationId: string,
  userId: string,
): Promise<OrganizationContext | undefined> {
  const membership = await store.get(organizationId, userId);
  if (!membership) return undefined;
  return { organizationId, userId, role: membership.role };
}
