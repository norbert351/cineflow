import { describe, expect, it } from 'vitest';
import { AuditService, InMemoryAuditStore, sanitizeState } from './audit.js';

describe('audit', () => {
  it('records immutable audit events', async () => {
    const store = new InMemoryAuditStore();
    const service = new AuditService(store);
    await service.record({ organizationId: 'org1', userId: 'u1', action: 'PRODUCTION_STARTED', resource: 'production', resourceId: 'pr1', previousState: { status: 'DRAFT' }, newState: { status: 'QUEUED' } });
    const events = await store.list('org1');
    expect(events.length).toBe(1);
    expect(events[0]?.action).toBe('PRODUCTION_STARTED');
  });

  it('strips secrets from recorded state', async () => {
    const sanitized = sanitizeState({ status: 'ACTIVE', apiKey: 'supersecret', note: 'token abc' });
    expect(sanitized?.status).toBe('ACTIVE');
    expect(sanitized?.apiKey).toBeUndefined();
    expect(sanitized?.note).toBeUndefined();
  });

  it('scopes audit queries by organization', async () => {
    const store = new InMemoryAuditStore();
    const service = new AuditService(store);
    await service.record({ organizationId: 'org1', userId: 'u1', action: 'X', resource: 'r', resourceId: '1' });
    await service.record({ organizationId: 'org2', userId: 'u9', action: 'Y', resource: 'r', resourceId: '2' });
    expect((await store.list('org1')).length).toBe(1);
  });
});
