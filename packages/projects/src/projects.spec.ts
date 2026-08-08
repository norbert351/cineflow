import { describe, expect, it } from 'vitest';
import { InMemoryProjectStore } from './projects.js';

const iso = '2026-08-01T10:00:00Z';

function project(projectId: string, organizationId: string, channelId: string) {
  return { schemaVersion: '1.0.0', projectId, organizationId, channelId, name: projectId, kind: 'SERIES' as const, status: 'ACTIVE' as const, createdAt: iso, updatedAt: iso };
}

describe('projects', () => {
  it('scopes projects to organization and channel', async () => {
    const store = new InMemoryProjectStore();
    await store.create(project('p1', 'org1', 'c1'));
    await store.create(project('p2', 'org1', 'c2'));
    await store.create(project('p1', 'org2', 'c1'));
    expect((await store.list('org1')).length).toBe(2);
    expect((await store.list('org1', 'c1')).length).toBe(1);
    expect(await store.get('org2', 'p1')).toBeDefined();
    expect(await store.get('org2', 'p2')).toBeUndefined();
  });

  it('archives tenant-scoped', async () => {
    const store = new InMemoryProjectStore();
    await store.create(project('p1', 'org1', 'c1'));
    await expect(store.archive('org2', 'p1')).rejects.toThrow(/not found/);
    const archived = await store.archive('org1', 'p1');
    expect(archived.status).toBe('ARCHIVED');
  });
});
