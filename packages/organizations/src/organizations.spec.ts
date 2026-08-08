import { describe, expect, it } from 'vitest';
import { InMemoryMembershipStore, InMemoryOrganizationStore, PermissionModel } from './organizations.js';

const iso = '2026-08-01T10:00:00Z';

describe('organizations and RBAC', () => {
  it('creates organizations and manages memberships', async () => {
    const orgs = new InMemoryOrganizationStore();
    await orgs.create({ schemaVersion: '1.0.0', organizationId: 'org1', name: 'Org One', ownerUserId: 'u1', createdAt: iso, status: 'ACTIVE' });
    const members = new InMemoryMembershipStore();
    await members.add({ schemaVersion: '1.0.0', organizationId: 'org1', userId: 'u1', role: 'OWNER', joinedAt: iso });
    await members.add({ schemaVersion: '1.0.0', organizationId: 'org1', userId: 'u2', role: 'EDITOR', joinedAt: iso });
    expect((await members.list('org1')).length).toBe(2);
    await members.setRole('org1', 'u2', 'ADMIN');
    expect((await members.get('org1', 'u2'))?.role).toBe('ADMIN');
  });

  it('centralizes the permission matrix', () => {
    const permissions = new PermissionModel();
    expect(permissions.can('OWNER', 'org.billing')).toBe(true);
    expect(permissions.can('ADMIN', 'production.approve')).toBe(true);
    expect(permissions.can('EDITOR', 'production.create')).toBe(true);
    expect(permissions.can('EDITOR', 'production.approve')).toBe(false);
    expect(permissions.can('EDITOR', 'org.credentials.manage')).toBe(false);
    expect(permissions.can('VIEWER', 'production.start')).toBe(false);
    expect(permissions.can('VIEWER', 'analytics.view')).toBe(true);
    expect(permissions.can(undefined, 'production.create')).toBe(false);
  });

  it('rejects role changes for non-members', async () => {
    const members = new InMemoryMembershipStore();
    await expect(members.setRole('org1', 'ghost', 'ADMIN')).rejects.toThrow(/not a member/);
  });
});
