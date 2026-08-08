import { describe, expect, it } from 'vitest';
import { InMemoryNotificationProvider, InMemoryNotificationStore, NotificationService } from './notifications.js';

describe('notifications', () => {
  it('fans out to every registered provider', async () => {
    const store = new InMemoryNotificationStore();
    const first = new InMemoryNotificationProvider();
    const second = new InMemoryNotificationProvider();
    const service = new NotificationService(store, [first, second]);
    await service.notify({ organizationId: 'org1', userId: 'u1', event: 'APPROVAL_REQUIRED', title: 'Approval needed', productionId: 'pr1' });
    expect(first.sent.length).toBe(1);
    expect(second.sent.length).toBe(1);
    expect(store.countUnread('org1', 'u1')).resolves.toBe(1);
  });

  it('lists per user and marks read', async () => {
    const store = new InMemoryNotificationStore();
    const service = new NotificationService(store, []);
    await service.notify({ organizationId: 'org1', userId: 'u1', event: 'PRODUCTION_COMPLETED', title: 'Done' });
    await service.notify({ organizationId: 'org1', userId: 'u2', event: 'QUOTA_WARNING', title: 'Quota' });
    const mine = await store.listForUser('org1', 'u1');
    expect(mine.length).toBe(1);
    await store.markRead('org1', mine[0]!.notificationId);
    expect(await store.countUnread('org1', 'u1')).toBe(0);
  });

  it('cannot mark another organization notification read', async () => {
    const store = new InMemoryNotificationStore();
    const service = new NotificationService(store, []);
    const created = await service.notify({ organizationId: 'org1', userId: 'u1', event: 'PRODUCTION_FAILED', title: 'Failed' });
    await expect(store.markRead('org2', created.notificationId)).rejects.toThrow(/not found/);
  });
});
