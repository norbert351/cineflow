import { describe, expect, it } from 'vitest';
import { DefaultCostModel, InMemoryQuotaStore, InMemoryUsageStore, QuotaService } from './usage.js';

const iso = '2026-08-01T10:00:00Z';

function event(eventId: string, organizationId = 'org1', operation = 'AI_CALL', units = 1) {
  return { schemaVersion: '1.0.0', eventId, organizationId, provider: 'openai', operation, units, costKind: 'ESTIMATED' as const, estimatedCostUsd: 0.01, timestamp: iso, metadata: {} };
}

describe('usage', () => {
  it('stores usage events immutably', async () => {
    const store = new InMemoryUsageStore();
    await store.record(event('ue1'));
    await expect(store.record(event('ue1'))).rejects.toThrow(/immutable/);
    expect((await store.list('org1')).length).toBe(1);
  });

  it('never claims exact cost for estimates or unknowns', () => {
    const model = new DefaultCostModel();
    expect(model.estimate('openai', 'AI_CALL', 5).costKind).toBe('ESTIMATED');
    expect(model.estimate('openai', 'AI_CALL', 5).estimatedCostUsd).toBe(0.05);
    expect(model.estimate('somewhere', 'MYSTERY_OP', 1).costKind).toBe('UNKNOWN');
    expect(model.estimate('somewhere', 'MYSTERY_OP', 1).estimatedCostUsd).toBeUndefined();
  });

  it('enforces BLOCK quotas and permits WARN and ALLOW_OVERAGE', async () => {
    const usage = new InMemoryUsageStore();
    await usage.record(event('ue1', 'org1', 'AI_CALL', 3));
    const quotas = new InMemoryQuotaStore();
    await quotas.set({ schemaVersion: '1.0.0', organizationId: 'org1', metric: 'AI_CALLS', limit: 2, action: 'BLOCK', period: 'MONTHLY' });
    const service = new QuotaService(quotas, usage);
    const check = await service.check('org1', 'AI_CALLS');
    expect(check.exceeded).toBe(true);
    expect(check.action).toBe('BLOCK');
    await expect(service.enforce('org1', 'AI_CALLS', 1)).rejects.toThrow(/BLOCK/);

    await quotas.set({ schemaVersion: '1.0.0', organizationId: 'org1', metric: 'AI_CALLS', limit: 2, action: 'WARN', period: 'MONTHLY' });
    await expect(service.enforce('org1', 'AI_CALLS', 1)).resolves.toBeUndefined();
    expect((await service.check('org1', 'AI_CALLS')).action).toBe('WARN');

    await quotas.set({ schemaVersion: '1.0.0', organizationId: 'org1', metric: 'AI_CALLS', limit: 2, action: 'ALLOW_OVERAGE', period: 'MONTHLY' });
    await expect(service.enforce('org1', 'AI_CALLS', 1)).resolves.toBeUndefined();
  });
});
