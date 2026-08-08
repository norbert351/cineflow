import { describe, expect, it } from 'vitest';
import { InMemoryApprovalStore, nextStatusFor } from './approvals.js';

const iso = '2026-08-01T10:00:00Z';

function approval(approvalId: string, productionId: string, organizationId = 'org1') {
  return {
    schemaVersion: '1.0.0', approvalId, organizationId, productionId, channelId: 'c1',
    action: 'PUBLISH' as const, status: 'PENDING' as const, requestedBy: 'u1', createdAt: iso,
    issues: [], revisionHistory: [],
  };
}

describe('approvals', () => {
  it('creates and lists pending approvals tenant-scoped', async () => {
    const store = new InMemoryApprovalStore();
    await store.create(approval('ap1', 'pr1', 'org1'));
    await store.create(approval('ap2', 'pr2', 'org2'));
    expect((await store.listPending('org1')).length).toBe(1);
    expect((await store.listForProduction('org1', 'pr1')).length).toBe(1);
  });

  it('records the full decision trail', async () => {
    const store = new InMemoryApprovalStore();
    await store.create(approval('ap1', 'pr1'));
    const decided = await store.decide('org1', 'ap1', 'APPROVED', 'u2', 'looks good', 'READY_TO_PUBLISH', 'PUBLISHING');
    expect(decided.status).toBe('DECIDED');
    expect(decided.decidedBy).toBe('u2');
    expect(decided.previousStatus).toBe('READY_TO_PUBLISH');
    expect(decided.newStatus).toBe('PUBLISHING');
  });

  it('only the first concurrent decision wins', async () => {
    const store = new InMemoryApprovalStore();
    await store.create(approval('ap1', 'pr1'));
    await store.decide('org1', 'ap1', 'APPROVED', 'u2', 'ok', 'READY_TO_PUBLISH', 'PUBLISHING');
    await expect(store.decide('org1', 'ap1', 'REJECTED', 'u3', 'no', 'READY_TO_PUBLISH', 'REVISION_REQUIRED')).rejects.toThrow(/already DECIDED/);
  });

  it('maps decisions to next production status', () => {
    expect(nextStatusFor('PUBLISH', 'APPROVED', 'READY_TO_PUBLISH')).toBe('APPROVED');
    expect(nextStatusFor('PUBLISH', 'REJECTED', 'READY_TO_PUBLISH')).toBe('REVISION_REQUIRED');
    expect(nextStatusFor('PRODUCTION_START', 'APPROVED', 'DRAFT')).toBe('APPROVED');
  });
});
