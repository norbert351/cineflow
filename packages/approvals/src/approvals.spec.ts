import { describe, expect, it } from 'vitest';
import { InMemoryApprovalStore, nextStatusFor } from './approvals.js';

const iso = '2026-08-01T10:00:00Z';

function approval(approvalId: string, productionId: string, organizationId = 'org1') {
  return {
    schemaVersion: '1.0.0', approvalId, organizationId, productionId, channelId: 'c1',
    action: 'PRODUCTION_CONTINUE' as const, status: 'PENDING' as const, requestedBy: 'u1', createdAt: iso,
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
    const decided = await store.decide('org1', 'ap1', 'APPROVED', 'u2', 'looks good', 'AWAITING_APPROVAL', 'VIDEO_READY');
    expect(decided.status).toBe('DECIDED');
    expect(decided.decidedBy).toBe('u2');
    expect(decided.previousStatus).toBe('AWAITING_APPROVAL');
    expect(decided.newStatus).toBe('VIDEO_READY');
  });

  it('only the first concurrent decision wins', async () => {
    const store = new InMemoryApprovalStore();
    await store.create(approval('ap1', 'pr1'));
    await store.decide('org1', 'ap1', 'APPROVED', 'u2', 'ok', 'AWAITING_APPROVAL', 'VIDEO_READY');
    await expect(store.decide('org1', 'ap1', 'REJECTED', 'u3', 'no', 'AWAITING_APPROVAL', 'REVISION_REQUIRED')).rejects.toThrow(/already DECIDED/);
  });

  it('maps decisions to next production status', () => {
    expect(nextStatusFor('PRODUCTION_CONTINUE', 'APPROVED', 'AWAITING_APPROVAL')).toBe('VIDEO_READY');
    expect(nextStatusFor('PRODUCTION_CONTINUE', 'REJECTED', 'AWAITING_APPROVAL')).toBe('REVISION_REQUIRED');
    expect(nextStatusFor('PRODUCTION_START', 'APPROVED', 'DRAFT')).toBe('APPROVED');
  });
});
