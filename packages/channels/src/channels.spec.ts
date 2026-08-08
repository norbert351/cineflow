import { describe, expect, it } from 'vitest';
import { InMemoryChannelStore } from './channels.js';

const iso = '2026-08-01T10:00:00Z';

function channel(channelId: string, organizationId: string) {
  return { schemaVersion: '1.0.0', channelId, organizationId, name: channelId, niche: 'documentary', language: 'en', status: 'ACTIVE' as const, createdAt: iso, updatedAt: iso };
}

describe('channels', () => {
  it('creates and lists channels per organization', async () => {
    const store = new InMemoryChannelStore();
    await store.create(channel('c1', 'org1'));
    await store.create(channel('c2', 'org1'));
    await store.create(channel('c1', 'org2'));
    expect((await store.list('org1')).length).toBe(2);
    expect((await store.list('org2')).length).toBe(1);
  });

  it('never returns another organization channel by id', async () => {
    const store = new InMemoryChannelStore();
    await store.create(channel('c1', 'org1'));
    expect(await store.get('org2', 'c1')).toBeUndefined();
  });

  it('updates and archives tenant-scoped', async () => {
    const store = new InMemoryChannelStore();
    await store.create(channel('c1', 'org1'));
    await expect(store.update('org2', 'c1', { name: 'x' })).rejects.toThrow(/not found/);
    const archived = await store.archive('org1', 'c1');
    expect(archived.status).toBe('ARCHIVED');
  });
});
